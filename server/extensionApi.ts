import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { supabase } from '../supabaseClient';
import {
  Appointment,
  AppointmentStatus,
  Department,
  DepartmentType,
  Patient,
  Procedure,
  ProcedureCategory,
  ScheduleSnapshot,
  Staff,
  UserAccount,
  UserRole,
} from '../types';
import { DEFAULT_ADMIN, DEPARTMENTS, MOCK_PROCEDURES } from '../constants';
import { calculateAge, timeStringToMinutes } from '../utils/timeUtils';
import { normalizeMachineCode, normalizeViText } from '../utils/hisAuditUtils';
import {
  buildTimelineDeviationsHisSyncPayload,
  resolveTimelineProcedureCategory,
} from '../utils/hisSyncUtils';
import { calculateDeviations } from '../utils/scheduleHistoryUtils';

const EXT_KEY_DOC_ID = 'sys_ext_api_config';

interface StoredExtensionKeyConfig {
  id: string;
  keyId: string;
  keyPrefix: string;
  keyHash: string;
  salt: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

interface LookupData {
  fetchedAt: number;
  patients: Patient[];
  staff: Staff[];
  procedures: Procedure[];
  snapshots: ScheduleSnapshot[];
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashApiKeyWithSalt(rawKey: string, salt: string): string {
  return sha256Hex(`${salt}:${rawKey}`);
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function getTodayVnIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year')?.value || '2026';
  const m = parts.find(p => p.type === 'month')?.value || '01';
  const d = parts.find(p => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function formatIsoToDdMmYyyy(isoDate: string): string {
  const parts = (isoDate || '').split('-');
  if (parts.length !== 3) return isoDate || '';
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getFirstName(fullName: string): string {
  const parts = (fullName || '').trim().split(/\s+/);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

function sanitizeSafeIdentifier(raw: unknown, maxLen = 64): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLen || !/^[a-zA-Z0-9_.-]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function parseCategoryFilter(raw: unknown): Set<ProcedureCategory> | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') return new Set();
  const tokens = raw
    .split(',')
    .map(t => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const result = new Set<ProcedureCategory>();
  for (const token of tokens) {
    const norm = normalizeViText(token);
    if (norm === 'lam sang' || norm === 'clinical') {
      result.add('Lâm sàng');
    } else if (norm === 'can lam sang' || norm === 'paraclinical') {
      result.add('Cận lâm sàng');
    } else if (norm === 'hanh chinh' || norm === 'administrative' || norm === 'admin') {
      result.add('Hành chính');
    } else if (norm === 'khac' || norm === 'other') {
      result.add('Khác');
    } else {
      return new Set();
    }
  }
  return result;
}

function getEffectiveHosts(req: Request): string[] {
  const hosts = new Set<string>();
  const addHeaderHosts = (val: string | string[] | undefined) => {
    const list = Array.isArray(val) ? val : val ? [val] : [];
    for (const item of list) {
      for (const part of item.split(',')) {
        const trimmed = part.trim();
        if (trimmed) hosts.add(trimmed);
      }
    }
  };
  addHeaderHosts(req.headers['x-forwarded-host']);
  addHeaderHosts(req.headers.host);
  return Array.from(hosts);
}

function isAllowedExtensionOrigin(origin: string | undefined, allowedHosts: string[]): boolean {
  if (!origin) return false;
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return true;
  if (/^moz-extension:\/\/[0-9a-f-]{8,64}$/i.test(origin)) return true;

  try {
    const parsed = new URL(origin);
    if (allowedHosts.includes(parsed.host)) {
      return true;
    }
  } catch {
    return false;
  }

  const extraOrigins = (process.env.MEDFLOW_ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return extraOrigins.includes(origin);
}

function isSameOriginAdminRequest(req: Request): boolean {
  const effectiveHosts = getEffectiveHosts(req);
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';

  if (origin) {
    try {
      return effectiveHosts.includes(new URL(origin).host);
    } catch {
      return false;
    }
  }
  if (referer) {
    try {
      return effectiveHosts.includes(new URL(referer).host);
    } catch {
      return false;
    }
  }
  // Allow non-browser server-to-server/curl calls that have no Origin/Referer
  return true;
}

async function fetchSupabaseTablePaged<T>(
  tableName: string,
  options?: {
    date?: string;
    startDate?: string;
    endDate?: string;
    likeIdPrefix?: string;
    excludeSystemTemplates?: boolean;
  }
): Promise<T[]> {
  const step = 1000;

  const buildBaseQuery = (withCount = false) => {
    let qb = withCount
      ? supabase.from(tableName).select('*', { count: 'exact' })
      : supabase.from(tableName).select('*');

    if (options?.date) {
      qb = qb.filter('data->>date', 'eq', options.date);
    } else {
      if (options?.startDate) {
        qb = qb.filter('data->>date', 'gte', options.startDate);
      }
      if (options?.endDate) {
        qb = qb.filter('data->>date', 'lte', options.endDate);
      }
    }

    if (options?.likeIdPrefix) {
      qb = qb.like('id', `${options.likeIdPrefix}%`);
    }

    if (options?.excludeSystemTemplates && tableName === 'templates') {
      qb = qb
        .not('id', 'like', 'snap_%')
        .not('id', 'like', 'bkp_%')
        .not('id', 'like', 'sys_%');
    }

    return qb;
  };

  const firstRes = await buildBaseQuery(true).range(0, step - 1);
  if (firstRes.error) {
    throw new Error(`Database query failed on ${tableName}`);
  }

  let all: any[] = firstRes.data ? [...firstRes.data] : [];
  const totalCount = typeof firstRes.count === 'number' ? firstRes.count : null;

  if (firstRes.data && firstRes.data.length === step) {
    if (totalCount !== null && totalCount > step) {
      const offsets: number[] = [];
      for (let offset = step; offset < totalCount; offset += step) {
        offsets.push(offset);
      }
      const CONCURRENCY = 6;
      for (let i = 0; i < offsets.length; i += CONCURRENCY) {
        const batchOffsets = offsets.slice(i, i + CONCURRENCY);
        const batchResults = await Promise.all(
          batchOffsets.map(offset => buildBaseQuery(false).range(offset, offset + step - 1))
        );
        for (const res of batchResults) {
          if (res.error) {
            throw new Error(`Database page query failed on ${tableName}`);
          }
          if (res.data && res.data.length > 0) {
            all = all.concat(res.data);
          }
        }
      }
    } else {
      let from = step;
      while (true) {
        const res = await buildBaseQuery(false).range(from, from + step - 1);
        if (res.error) {
          throw new Error(`Database sequential query failed on ${tableName}`);
        }
        if (!res.data || res.data.length === 0) break;
        all = all.concat(res.data);
        if (res.data.length < step) break;
        from += step;
      }
    }
  }

  return all.map(row => {
    if (row.data && typeof row.data === 'object') {
      return { ...row.data, id: row.id };
    }
    return row;
  }) as T[];
}

async function getLookupData(): Promise<LookupData> {
  const now = Date.now();
  const [patients, staff, dbProcedures, rawSnapshots] = await Promise.all([
    fetchSupabaseTablePaged<Patient>('patients'),
    fetchSupabaseTablePaged<Staff>('staff'),
    fetchSupabaseTablePaged<Procedure>('procedures'),
    fetchSupabaseTablePaged<ScheduleSnapshot>('templates', { likeIdPrefix: 'snap_' }),
  ]);

  const snapshots = rawSnapshots.map(s => ({
    ...s,
    id: String(s.id || '').replace(/^snap_/, ''),
  }));

  const procedures = dbProcedures.length > 0 ? dbProcedures : MOCK_PROCEDURES;

  return {
    fetchedAt: now,
    patients,
    staff,
    procedures,
    snapshots,
  };
}

async function getStoredExtensionKeyConfig(): Promise<StoredExtensionKeyConfig | null> {
  const { data, error } = await supabase
    .from('templates')
    .select('id, data')
    .eq('id', EXT_KEY_DOC_ID)
    .maybeSingle();

  if (error || !data || !data.data || typeof data.data !== 'object') {
    return null;
  }

  const cfg = { ...(data.data as any), id: data.id } as StoredExtensionKeyConfig;
  if (!cfg.keyHash || !cfg.salt) {
    return null;
  }

  return cfg;
}

async function verifyAdminCredentials(username: string, password: string): Promise<{ ok: boolean; status: number; error?: string; user?: UserAccount }> {
  const cleanUser = username.trim().toLowerCase();
  const cleanPass = password.trim();
  if (!cleanUser || !cleanPass) {
    return { ok: false, status: 400, error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu Quản trị viên.' };
  }

  const dbUsers = await fetchSupabaseTablePaged<UserAccount>('users');
  const allUsersMap = new Map<string, UserAccount>();
  allUsersMap.set(DEFAULT_ADMIN.username.toLowerCase(), DEFAULT_ADMIN);
  dbUsers.forEach(u => {
    if (u?.username) {
      allUsersMap.set(u.username.trim().toLowerCase(), u);
    }
  });

  const matched = allUsersMap.get(cleanUser);
  if (!matched || !matched.password || !timingSafeStringEqual(cleanPass, matched.password.trim())) {
    return { ok: false, status: 401, error: 'Tên đăng nhập hoặc mật khẩu Quản trị viên không chính xác.' };
  }

  if (matched.role !== UserRole.ADMIN) {
    return { ok: false, status: 403, error: 'Chỉ tài khoản Quản trị viên (ADMIN) mới có quyền quản lý API Key.' };
  }

  return { ok: true, status: 200, user: matched };
}

function extractApiKeyFromRequest(req: Request): string {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

async function requireExtensionApiKey(req: Request, res: Response, next: NextFunction) {
  const suppliedKey = extractApiKeyFromRequest(req);
  if (!suppliedKey) {
    return res.status(401).json({
      ok: false,
      error: 'Thiếu API Key xác thực. Vui lòng gửi header X-API-Key hoặc Authorization: Bearer <key>.',
    });
  }

  const envKey = (process.env.MEDFLOW_EXTENSION_API_KEY || '').trim();
  if (envKey) {
    if (!timingSafeStringEqual(suppliedKey, envKey)) {
      return res.status(401).json({ ok: false, error: 'API Key không hợp lệ.' });
    }
    return next();
  }

  try {
    const storedCfg = await getStoredExtensionKeyConfig();
    if (!storedCfg) {
      return res.status(503).json({
        ok: false,
        error: 'Chưa cấu hình API Key trên hệ thống. Quản trị viên cần tạo API Key trong MedFlow hoặc thiết lập MEDFLOW_EXTENSION_API_KEY.',
      });
    }

    const candidateHash = hashApiKeyWithSalt(suppliedKey, storedCfg.salt);
    if (!timingSafeStringEqual(candidateHash, storedCfg.keyHash)) {
      return res.status(401).json({ ok: false, error: 'API Key không hợp lệ.' });
    }

    return next();
  } catch {
    return res.status(500).json({ ok: false, error: 'Không thể xác thực API Key lúc này.' });
  }
}

export interface ExtensionProcedureRecord {
  appointmentId: string;
  deptId: string;
  deptName: string;
  performingDeptId: string;
  performingDeptName: string;
  executionDate: string;
  executionDateDisplay: string;
  date: string;
  displayDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  procedureId: string;
  procedureName: string;
  procedureCategory: ProcedureCategory;
  procedureType: ProcedureCategory;
  isAdministrative: boolean;
  isClinical: boolean;
  patientId: string;
  patientCode: string;
  patientName: string;
  patientGender: string;
  patientDob: string;
  patientAge: number | null;
  bedNumber: string;
  roomNumber: string;
  bedType: string;
  insuranceLevel: string;
  patientStatus: string;
  dischargeDate: string | null;
  machineCode: string;
  rawMachineId: string;
  mainStaffId: string;
  mainStaffName: string;
  mainStaffRole: string;
  assistant1Id: string | null;
  assistant1Name: string;
  assistant2Id: string | null;
  assistant2Name: string;
  notes: string;
  status: AppointmentStatus;
  isDeleted: boolean;
  updatedAt: string | null;
}

function enrichAppointment(
  appt: Appointment,
  patientMap: Map<string, Patient>,
  staffMap: Map<string, Staff>,
  procMap: Map<string, Procedure>,
  deptMap: Map<string, Department>
): ExtensionProcedureRecord {
  const pat = patientMap.get(appt.patientId);
  const proc = procMap.get(appt.procedureId);
  const mainSt = staffMap.get(appt.staffId);
  const asst1St = appt.assistant1Id ? staffMap.get(appt.assistant1Id) : undefined;
  const asst2St = appt.assistant2Id ? staffMap.get(appt.assistant2Id) : undefined;

  const ownerDeptId = appt.deptId || proc?.deptId || '';
  const ownerDept = deptMap.get(ownerDeptId);
  const perfDeptId = proc?.deptId || appt.deptId || '';
  const perfDept = deptMap.get(perfDeptId);

  const procedureCategory = resolveTimelineProcedureCategory(proc);
  const parsedAge = pat?.dob ? Number(calculateAge(pat.dob)) : NaN;
  const durationMinutes = Math.max(
    0,
    timeStringToMinutes(appt.endTime) - timeStringToMinutes(appt.startTime)
  );
  const rawMachineId = appt.assignedMachineId || '';
  const itemDate = appt.date || '';
  const itemDateDisplay = formatIsoToDdMmYyyy(itemDate);

  return {
    appointmentId: appt.id,
    deptId: ownerDeptId,
    deptName: ownerDept?.name || ownerDeptId,
    performingDeptId: perfDeptId,
    performingDeptName: perfDept?.name || ownerDept?.name || perfDeptId,
    executionDate: itemDate,
    executionDateDisplay: itemDateDisplay,
    date: itemDate,
    displayDate: itemDateDisplay,
    startTime: appt.startTime || '',
    endTime: appt.endTime || '',
    durationMinutes,
    procedureId: appt.procedureId,
    procedureName: proc?.name || 'Thủ thuật không rõ',
    procedureCategory,
    procedureType: procedureCategory,
    isAdministrative: procedureCategory === 'Hành chính',
    isClinical: procedureCategory === 'Lâm sàng' || procedureCategory === 'Cận lâm sàng',
    patientId: appt.patientId,
    patientCode: pat?.code || '',
    patientName: pat?.name || 'Không rõ bệnh nhân',
    patientGender: pat?.gender || '',
    patientDob: pat?.dob || '',
    patientAge: !isNaN(parsedAge) ? parsedAge : null,
    bedNumber: pat?.bedNumber || '',
    roomNumber: pat?.roomNumber || '',
    bedType: pat?.bedType || '',
    insuranceLevel: pat?.insuranceLevel || '',
    patientStatus: pat?.status || '',
    dischargeDate: pat?.dischargeDate || null,
    machineCode: normalizeMachineCode(rawMachineId),
    rawMachineId,
    mainStaffId: appt.staffId || '',
    mainStaffName: mainSt?.name || '',
    mainStaffRole: mainSt?.role || '',
    assistant1Id: appt.assistant1Id || null,
    assistant1Name: asst1St?.name || '',
    assistant2Id: appt.assistant2Id || null,
    assistant2Name: asst2St?.name || '',
    notes: appt.notes || '',
    status: appt.status,
    isDeleted: Boolean(appt.isDeleted),
    updatedAt: appt.updatedAt || null,
  };
}

function matchesDepartmentScope(
  appt: Appointment,
  targetDept: Department | undefined,
  targetDeptId: string,
  procMap: Map<string, Procedure>,
  patientMap: Map<string, Patient>,
  deptMap: Map<string, Department>
): boolean {
  const proc = procMap.get(appt.procedureId);
  const procDeptId = proc?.deptId || appt.deptId;
  if (targetDept?.type === DepartmentType.SUPPORT) {
    return procDeptId === targetDeptId || appt.deptId === targetDeptId;
  }
  if (appt.deptId === targetDeptId || procDeptId === targetDeptId) {
    return true;
  }
  const pat = patientMap.get(appt.patientId);
  if (pat && pat.admittedByDeptId === targetDeptId) {
    const perfDept = deptMap.get(procDeptId);
    if (perfDept?.type === DepartmentType.SUPPORT || !perfDept) {
      return true;
    }
  }
  return false;
}

export function createExtensionApiRouter(): express.Router {
  const router = express.Router();

  // Security headers + strict CORS allowlist for Chrome Extension & same-origin
  router.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin) {
      if (isAllowedExtensionOrigin(origin, getEffectiveHosts(req))) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
      } else if (req.method === 'OPTIONS') {
        return res.status(403).json({ ok: false, error: 'Origin không được phép truy cập.' });
      }
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  // =========================================================
  // Admin Key Management Routes (Same-Origin + Server-Verified Admin)
  // =========================================================
  router.get('/admin/status', async (req: Request, res: Response) => {
    if (!isSameOriginAdminRequest(req)) {
      return res.status(403).json({ ok: false, error: 'Chỉ cho phép truy cập từ trang quản trị MedFlow.' });
    }
    try {
      const envKey = (process.env.MEDFLOW_EXTENSION_API_KEY || '').trim();
      const storedCfg = await getStoredExtensionKeyConfig();

      return res.json({
        ok: true,
        isConfigured: Boolean(envKey || storedCfg),
        mode: envKey ? 'env' : storedCfg ? 'managed' : 'unconfigured',
        envOverrideActive: Boolean(envKey),
        keyPrefix: envKey ? `${envKey.slice(0, 8)}...` : storedCfg?.keyPrefix || null,
        createdAt: storedCfg?.createdAt || null,
        createdBy: storedCfg?.createdBy || null,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Không thể kiểm tra trạng thái API Key.' });
    }
  });

  router.post('/admin/key/rotate', async (req: Request, res: Response) => {
    if (!isSameOriginAdminRequest(req)) {
      return res.status(403).json({ ok: false, error: 'Yêu cầu không hợp lệ.' });
    }

    const envKey = (process.env.MEDFLOW_EXTENSION_API_KEY || '').trim();
    if (envKey) {
      return res.status(409).json({
        ok: false,
        error: 'Hệ thống đang dùng MEDFLOW_EXTENSION_API_KEY trong biến môi trường Secrets. Hãy chỉnh sửa trực tiếp trong Secrets nếu muốn đổi key.',
      });
    }

    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    try {
      const authResult = await verifyAdminCredentials(username, password);
      if (!authResult.ok || !authResult.user) {
        return res.status(authResult.status).json({ ok: false, error: authResult.error });
      }

      const rawKey = `mf_ext_${crypto.randomBytes(24).toString('hex')}`;
      const salt = crypto.randomBytes(16).toString('hex');
      const keyHash = hashApiKeyWithSalt(rawKey, salt);
      const nowIso = new Date().toISOString();
      const configPayload: StoredExtensionKeyConfig = {
        id: EXT_KEY_DOC_ID,
        keyId: crypto.randomBytes(8).toString('hex'),
        keyPrefix: `${rawKey.slice(0, 13)}...`,
        keyHash,
        salt,
        createdAt: nowIso,
        createdBy: authResult.user.username,
        updatedAt: nowIso,
      };

      const { error } = await supabase.from('templates').upsert({
        id: EXT_KEY_DOC_ID,
        data: configPayload,
      });

      if (error) {
        return res.status(500).json({ ok: false, error: 'Không thể lưu cấu hình API Key mới lên máy chủ.' });
      }

      return res.json({
        ok: true,
        apiKey: rawKey,
        keyPrefix: configPayload.keyPrefix,
        createdAt: configPayload.createdAt,
        createdBy: configPayload.createdBy,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Lỗi máy chủ khi tạo API Key.' });
    }
  });

  router.post('/admin/key/revoke', async (req: Request, res: Response) => {
    if (!isSameOriginAdminRequest(req)) {
      return res.status(403).json({ ok: false, error: 'Yêu cầu không hợp lệ.' });
    }

    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    try {
      const authResult = await verifyAdminCredentials(username, password);
      if (!authResult.ok) {
        return res.status(authResult.status).json({ ok: false, error: authResult.error });
      }

      const { error } = await supabase.from('templates').delete().eq('id', EXT_KEY_DOC_ID);
      if (error) {
        return res.status(500).json({ ok: false, error: 'Không thể thu hồi API Key.' });
      }

      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ ok: false, error: 'Lỗi máy chủ khi thu hồi API Key.' });
    }
  });

  // =========================================================
  // Authenticated Extension Read-Only Data Endpoints
  // =========================================================
  router.get('/health', requireExtensionApiKey, async (_req: Request, res: Response) => {
    try {
      const [apptCountRes, patCountRes, staffCountRes, procCountRes] = await Promise.all([
        supabase.from('appointments').select('id', { count: 'exact', head: true }),
        supabase.from('patients').select('id', { count: 'exact', head: true }),
        supabase.from('staff').select('id', { count: 'exact', head: true }),
        supabase.from('procedures').select('id', { count: 'exact', head: true }),
      ]);

      return res.json({
        ok: true,
        apiVersion: '1.0.0',
        serverTime: new Date().toISOString(),
        todayVn: getTodayVnIso(),
        counts: {
          appointments: apptCountRes.count ?? 0,
          patients: patCountRes.count ?? 0,
          staff: staffCountRes.count ?? 0,
          procedures: procCountRes.count ?? 0,
        },
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Không thể kết nối cơ sở dữ liệu.' });
    }
  });

  router.get('/meta', requireExtensionApiKey, async (_req: Request, res: Response) => {
    try {
      const { staff, procedures } = await getLookupData();
      const deptMap = new Map(DEPARTMENTS.map(d => [d.id, d]));

      const enrichedProcedures = procedures.map(p => {
        const category = resolveTimelineProcedureCategory(p);
        return {
          ...p,
          deptName: deptMap.get(p.deptId)?.name || p.deptId,
          procedureCategory: category,
          isAdministrative: category === 'Hành chính',
          isClinical: category === 'Lâm sàng' || category === 'Cận lâm sàng',
        };
      });

      const enrichedStaff = staff.map(s => ({
        id: s.id,
        name: s.name,
        role: s.role,
        deptId: s.deptId,
        deptName: deptMap.get(s.deptId)?.name || s.deptId,
        mainCapabilityIds: s.mainCapabilityIds || [],
        assistantCapabilityIds: s.assistantCapabilityIds || [],
        isResigned: Boolean(s.isResigned),
      }));

      return res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        categories: ['Lâm sàng', 'Cận lâm sàng', 'Hành chính', 'Khác'],
        departments: DEPARTMENTS,
        procedures: enrichedProcedures,
        staff: enrichedStaff,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Không thể tải danh mục hệ thống.' });
    }
  });

  router.get('/procedures', requireExtensionApiKey, async (req: Request, res: Response) => {
    try {
      const dateRaw = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const startDateRaw = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const endDateRaw = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';

      if (dateRaw && !isValidIsoDate(dateRaw)) {
        return res.status(400).json({ ok: false, error: 'Tham số date phải có định dạng YYYY-MM-DD hợp lệ.' });
      }
      if (startDateRaw && !isValidIsoDate(startDateRaw)) {
        return res.status(400).json({ ok: false, error: 'Tham số startDate phải có định dạng YYYY-MM-DD hợp lệ.' });
      }
      if (endDateRaw && !isValidIsoDate(endDateRaw)) {
        return res.status(400).json({ ok: false, error: 'Tham số endDate phải có định dạng YYYY-MM-DD hợp lệ.' });
      }
      if (startDateRaw && endDateRaw && startDateRaw > endDateRaw) {
        return res.status(400).json({ ok: false, error: 'startDate không được lớn hơn endDate.' });
      }

      const deptId = sanitizeSafeIdentifier(req.query.deptId);
      const performingDeptId = sanitizeSafeIdentifier(req.query.performingDeptId);
      const patientId = sanitizeSafeIdentifier(req.query.patientId);
      const staffId = sanitizeSafeIdentifier(req.query.staffId);
      const procedureId = sanitizeSafeIdentifier(req.query.procedureId);
      if ([deptId, performingDeptId, patientId, staffId, procedureId].some(v => v === '')) {
        return res.status(400).json({ ok: false, error: 'Tham số định danh chứa ký tự không hợp lệ.' });
      }

      const patientCodeRaw = typeof req.query.patientCode === 'string' ? req.query.patientCode.trim().slice(0, 64) : '';
      const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      if (statusRaw && !['Scheduled', 'InProgress', 'Completed', 'Conflict'].includes(statusRaw)) {
        return res.status(400).json({ ok: false, error: 'Tham số status không hợp lệ.' });
      }

      const categoryFilter = parseCategoryFilter(req.query.category);
      if (categoryFilter && categoryFilter.size === 0) {
        return res.status(400).json({
          ok: false,
          error: 'Tham số category chỉ nhận: Lâm sàng, Cận lâm sàng, Hành chính, Khác (hoặc clinical, administrative).',
        });
      }

      const machineCodeFilter = typeof req.query.machineCode === 'string'
        ? normalizeMachineCode(req.query.machineCode.trim().slice(0, 32))
        : '';
      const searchNorm = typeof req.query.search === 'string'
        ? normalizeViText(req.query.search.trim().slice(0, 100))
        : '';
      const includeDeleted = req.query.includeDeleted === 'true' || req.query.includeDeleted === '1';

      const parsedPage = Number.parseInt(String(req.query.page ?? '1'), 10);
      const parsedLimit = Number.parseInt(String(req.query.limit ?? '500'), 10);
      const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
      const limit = Number.isFinite(parsedLimit) ? Math.min(2000, Math.max(1, parsedLimit)) : 500;

      const [{ patients, staff, procedures }, rawAppointments] = await Promise.all([
        getLookupData(),
        fetchSupabaseTablePaged<Appointment>('appointments', {
          date: dateRaw || undefined,
          startDate: !dateRaw && startDateRaw ? startDateRaw : undefined,
          endDate: !dateRaw && endDateRaw ? endDateRaw : undefined,
        }),
      ]);

      const patientMap = new Map<string, Patient>();
      patients.forEach(p => patientMap.set(p.id, p));
      const staffMap = new Map<string, Staff>();
      staff.forEach(s => staffMap.set(s.id, s));
      const procMap = new Map<string, Procedure>();
      procedures.forEach(p => procMap.set(p.id, p));
      const deptMap = new Map<string, Department>();
      DEPARTMENTS.forEach(d => deptMap.set(d.id, d));

      const targetDept = deptId ? deptMap.get(deptId) : undefined;
      const patientCodeNorm = patientCodeRaw ? patientCodeRaw.toLowerCase() : '';

      const filteredAppts = rawAppointments.filter(appt => {
        if (!appt) return false;
        if (!includeDeleted && appt.isDeleted) return false;
        if (deptId && !matchesDepartmentScope(appt, targetDept, deptId, procMap, patientMap, deptMap)) {
          return false;
        }
        if (patientId && appt.patientId !== patientId) return false;
        if (procedureId && appt.procedureId !== procedureId) return false;
        if (statusRaw && appt.status !== statusRaw) return false;
        if (staffId && appt.staffId !== staffId && appt.assistant1Id !== staffId && appt.assistant2Id !== staffId) {
          return false;
        }
        if (performingDeptId) {
          const proc = procMap.get(appt.procedureId);
          const perfDept = proc?.deptId || appt.deptId;
          if (perfDept !== performingDeptId) return false;
        }
        if (patientCodeNorm) {
          const pat = patientMap.get(appt.patientId);
          if ((pat?.code || '').trim().toLowerCase() !== patientCodeNorm) return false;
        }
        return true;
      });

      const enrichedAll: ExtensionProcedureRecord[] = [];
      const summaryByCategory: Record<ProcedureCategory, number> = {
        'Lâm sàng': 0,
        'Cận lâm sàng': 0,
        'Hành chính': 0,
        'Khác': 0,
      };

      for (const appt of filteredAppts) {
        const item = enrichAppointment(appt, patientMap, staffMap, procMap, deptMap);
        if (categoryFilter && !categoryFilter.has(item.procedureCategory)) continue;
        if (machineCodeFilter && item.machineCode !== machineCodeFilter) continue;
        if (searchNorm) {
          const haystack = normalizeViText(
            `${item.patientCode} ${item.patientName} ${item.procedureName} ${item.mainStaffName} ${item.assistant1Name} ${item.assistant2Name} ${item.machineCode} ${item.notes}`
          );
          if (!haystack.includes(searchNorm)) continue;
        }
        summaryByCategory[item.procedureCategory] = (summaryByCategory[item.procedureCategory] || 0) + 1;
        enrichedAll.push(item);
      }

      enrichedAll.sort((a, b) => {
        const dateCmp = (a.executionDate || '').localeCompare(b.executionDate || '');
        if (dateCmp !== 0) return dateCmp;
        const fnCmp = getFirstName(a.patientName).localeCompare(getFirstName(b.patientName), 'vi');
        if (fnCmp !== 0) return fnCmp;
        const nameCmp = a.patientName.localeCompare(b.patientName, 'vi');
        if (nameCmp !== 0) return nameCmp;
        return timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime);
      });

      const totalItems = enrichedAll.length;
      const totalPages = Math.max(1, Math.ceil(totalItems / limit));
      const offset = (page - 1) * limit;
      const items = enrichedAll.slice(offset, offset + limit);

      return res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        filters: {
          date: dateRaw || null,
          startDate: startDateRaw || null,
          endDate: endDateRaw || null,
          deptId: deptId || null,
          performingDeptId: performingDeptId || null,
          patientId: patientId || null,
          patientCode: patientCodeRaw || null,
          staffId: staffId || null,
          procedureId: procedureId || null,
          category: categoryFilter ? Array.from(categoryFilter) : null,
          status: statusRaw || null,
          includeDeleted,
        },
        pagination: {
          page,
          limit,
          totalItems,
          totalPages,
          hasMore: page < totalPages,
          nextPage: page < totalPages ? page + 1 : null,
        },
        summaryByCategory,
        procedures: items,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Không thể truy vấn danh sách thủ thuật.' });
    }
  });

  router.get('/procedures/changes', requireExtensionApiKey, async (req: Request, res: Response) => {
    try {
      const dateRaw = typeof req.query.date === 'string' && req.query.date.trim()
        ? req.query.date.trim()
        : getTodayVnIso();
      if (!isValidIsoDate(dateRaw)) {
        return res.status(400).json({ ok: false, error: 'Tham số date phải có định dạng YYYY-MM-DD hợp lệ.' });
      }

      const deptId = sanitizeSafeIdentifier(req.query.deptId);
      if (deptId === '') {
        return res.status(400).json({ ok: false, error: 'Tham số deptId không hợp lệ.' });
      }

      const [{ patients, staff, procedures, snapshots }, dayAppointments] = await Promise.all([
        getLookupData(),
        fetchSupabaseTablePaged<Appointment>('appointments', { date: dateRaw }),
      ]);

      const targetDepts = deptId
        ? DEPARTMENTS.filter(d => d.id === deptId)
        : DEPARTMENTS;

      if (deptId && targetDepts.length === 0) {
        return res.status(404).json({ ok: false, error: 'Không tìm thấy khoa yêu cầu.' });
      }

      const departmentsResult = targetDepts
        .map(dept => {
          const deptDayAppts = dayAppointments.filter(
            a => a && a.date === dateRaw && a.deptId === dept.id && !a.isDeleted
          );
          const snap = snapshots.find(s => s.deptId === dept.id && s.date === dateRaw);
          if (!snap) {
            if (!deptId) return null;
            return {
              deptId: dept.id,
              deptName: dept.name,
              hasSnapshot: false,
              snapshotCreatedAt: null,
              snapshotCreatedBy: null,
              totalChanges: 0,
              summaryByChangeType: { NEW: 0, MODIFIED: 0, DELETED: 0 },
              summaryByCategory: { 'Lâm sàng': 0, 'Cận lâm sàng': 0, 'Hành chính': 0, 'Khác': 0 },
              changes: [],
            };
          }
          const snapAppts = (snap.appointments || []).filter(a => a && !a.isDeleted);
          const deviations = calculateDeviations(
            deptDayAppts,
            snapAppts,
            patients,
            procedures,
            staff,
            dept.id,
            dateRaw,
            true
          );
          const payload = buildTimelineDeviationsHisSyncPayload({
            currentDept: dept,
            date: dateRaw,
            deviations,
            patients,
            staff,
            procedures,
            isExplicitSnapshot: true,
            source: 'EXTENSION_REQUEST',
          });
          return {
            deptId: dept.id,
            deptName: dept.name,
            hasSnapshot: true,
            snapshotCreatedAt: snap.createdAt,
            snapshotCreatedBy: snap.createdBy,
            totalChanges: payload.totalChanges,
            summaryByChangeType: payload.summaryByChangeType,
            summaryByCategory: payload.summaryByCategory,
            changes: payload.changes,
          };
        })
        .filter(Boolean);

      return res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        executionDate: dateRaw,
        executionDateDisplay: formatIsoToDdMmYyyy(dateRaw),
        departments: departmentsResult,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Không thể tính toán biến động thủ thuật.' });
    }
  });

  router.get('/patients', requireExtensionApiKey, async (req: Request, res: Response) => {
    try {
      const deptId = sanitizeSafeIdentifier(req.query.deptId);
      if (deptId === '') {
        return res.status(400).json({ ok: false, error: 'Tham số deptId không hợp lệ.' });
      }

      const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const searchNorm = typeof req.query.search === 'string'
        ? normalizeViText(req.query.search.trim().slice(0, 100))
        : '';

      const parsedPage = Number.parseInt(String(req.query.page ?? '1'), 10);
      const parsedLimit = Number.parseInt(String(req.query.limit ?? '500'), 10);
      const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
      const limit = Number.isFinite(parsedLimit) ? Math.min(2000, Math.max(1, parsedLimit)) : 500;

      const { patients } = await getLookupData();
      const deptMap = new Map(DEPARTMENTS.map(d => [d.id, d]));

      const filtered = patients.filter(p => {
        if (!p) return false;
        if (deptId && p.admittedByDeptId !== deptId) return false;
        if (statusRaw && p.status !== statusRaw) return false;
        if (searchNorm) {
          const hay = normalizeViText(`${p.code || ''} ${p.name || ''} ${p.bedNumber || ''} ${p.note || ''}`);
          if (!hay.includes(searchNorm)) return false;
        }
        return true;
      });

      const sorted = [...filtered].sort((a, b) => {
        const fnCmp = getFirstName(a.name).localeCompare(getFirstName(b.name), 'vi');
        if (fnCmp !== 0) return fnCmp;
        return (a.name || '').localeCompare(b.name || '', 'vi');
      });

      const totalItems = sorted.length;
      const totalPages = Math.max(1, Math.ceil(totalItems / limit));
      const offset = (page - 1) * limit;
      const items = sorted.slice(offset, offset + limit).map(p => {
        const parsedAge = p.dob ? Number(calculateAge(p.dob)) : NaN;
        return {
          ...p,
          age: !isNaN(parsedAge) ? parsedAge : null,
          admittedByDeptName: p.admittedByDeptId ? (deptMap.get(p.admittedByDeptId)?.name || p.admittedByDeptId) : '',
        };
      });

      return res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        pagination: {
          page,
          limit,
          totalItems,
          totalPages,
          hasMore: page < totalPages,
          nextPage: page < totalPages ? page + 1 : null,
        },
        patients: items,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Không thể tải danh sách bệnh nhân.' });
    }
  });

  router.use((_req: Request, res: Response) => {
    return res.status(404).json({ ok: false, error: 'Endpoint API Extension không tồn tại.' });
  });

  return router;
}
