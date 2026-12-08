import type { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// ============================================================================
// Standalone Supabase Client (Zero relative imports for reliable Vercel ESM)
// ============================================================================
const procEnv = typeof process !== 'undefined' && process.env ? process.env : {};
const SUPABASE_URL =
  procEnv.VITE_SUPABASE_URL ||
  procEnv.SUPABASE_URL ||
  'https://chavuvjjrimdeomjexej.supabase.co';
const SUPABASE_KEY =
  procEnv.VITE_SUPABASE_ANON_KEY ||
  procEnv.VITE_SUPABASE_KEY ||
  procEnv.SUPABASE_ANON_KEY ||
  procEnv.SUPABASE_KEY ||
  'sb_publishable_sqTxQqDBQA6D9e35A0vq5w_JNFXAJ6a';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const EXT_KEY_DOC_ID = 'sys_ext_api_config';

type ProcedureCategory = 'Lâm sàng' | 'Cận lâm sàng' | 'Hành chính' | 'Khác';

interface DepartmentItem {
  id: string;
  name: string;
  type: 'CLINICAL' | 'SUPPORT';
}

const DEPARTMENTS: DepartmentItem[] = [
  { id: 'dept_noi', name: 'Khoa Nội', type: 'CLINICAL' },
  { id: 'dept_ngoai', name: 'Khoa Ngoại', type: 'CLINICAL' },
  { id: 'dept_lao', name: 'Khoa Lão', type: 'CLINICAL' },
  { id: 'dept_ungbuou', name: 'Khoa Ung Bướu', type: 'CLINICAL' },
  { id: 'dept_chamcuu', name: 'Khoa Châm Cứu', type: 'CLINICAL' },
  { id: 'dept_phcn', name: 'Phục hồi chức năng', type: 'SUPPORT' },
  { id: 'dept_xetnghiem', name: 'Xét nghiệm', type: 'SUPPORT' },
  { id: 'dept_cdha', name: 'Chẩn đoán hình ảnh', type: 'SUPPORT' },
  { id: 'dept_duoc', name: 'Khoa Dược', type: 'SUPPORT' },
];

const DEFAULT_ADMIN_ACCOUNT = {
  id: 'u_admin',
  username: 'admin',
  password: 'Huyhuyhuy2@',
  fullName: 'Hệ thống Quản trị',
  role: 'ADMIN',
};

const FALLBACK_PROCEDURES: any[] = [
  { id: 'pr_kham', name: 'Khám bệnh', category: 'Lâm sàng', durationMinutes: 10, deptId: 'dept_phcn' },
  { id: 'pr_diencham', name: 'Điện châm', category: 'Lâm sàng', durationMinutes: 30, deptId: 'dept_phcn' },
  { id: 'pr_thuycham', name: 'Thủy châm', category: 'Lâm sàng', durationMinutes: 15, deptId: 'dept_phcn' },
  { id: 'pr_cuu', name: 'Cứu ngải', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_phcn' },
  { id: 'pr_hongngoai', name: 'Hồng ngoại', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_phcn' },
  { id: 'pr_dienxung', name: 'Điện xung', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_phcn' },
  { id: 'pr_xoa_bop', name: 'Xoa bóp bấm huyệt', category: 'Lâm sàng', durationMinutes: 30, deptId: 'dept_phcn' },
  { id: 'pr_keo_gian', name: 'Kéo giãn cột sống', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_phcn' },
  { id: 'pr_sieu_am_tt', name: 'Siêu âm trị liệu', category: 'Lâm sàng', durationMinutes: 15, deptId: 'dept_phcn' },
  { id: 'pr_song_ngan', name: 'Sóng ngắn', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_phcn' },
  { id: 'pr_tap_vd', name: 'Tập vận động', category: 'Lâm sàng', durationMinutes: 30, deptId: 'dept_phcn' },
  { id: 'pr_paraffin', name: 'Paraffin', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_phcn' },
  { id: 'pr_laser', name: 'Laser trị liệu', category: 'Lâm sàng', durationMinutes: 15, deptId: 'dept_phcn' },
  { id: 'pr4', name: 'Siêu âm', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_cdha' },
  { id: 'pr5', name: 'Xét nghiệm máu', category: 'Lâm sàng', durationMinutes: 15, deptId: 'dept_xetnghiem' },
  { id: 'pr6', name: 'Sắc thuốc', category: 'Lâm sàng', durationMinutes: 120, deptId: 'dept_duoc' },
  { id: 'pr_lao_diencham', name: 'Điện châm', category: 'Lâm sàng', durationMinutes: 30, deptId: 'dept_lao' },
  { id: 'pr_lao_thuycham', name: 'Thủy châm', category: 'Lâm sàng', durationMinutes: 15, deptId: 'dept_lao' },
  { id: 'pr_lao_cuu', name: 'Cứu ngải', category: 'Lâm sàng', durationMinutes: 20, deptId: 'dept_lao' },
  { id: 'pr_lao_xoa_bop', name: 'Xoa bóp bấm huyệt', category: 'Lâm sàng', durationMinutes: 30, deptId: 'dept_lao' },
];

interface StoredExtensionKeyConfig {
  id: string;
  keyId: string;
  keyPrefix: string;
  keyHash: string;
  salt: string;
  sealedKey?: string;
  locked?: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

// ============================================================================
// Pure Utility Helpers
// ============================================================================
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

function getKeySealCipherKey(): Buffer {
  const secretSeed =
    (procEnv.MEDFLOW_KEY_SEAL_SECRET || '').trim() ||
    `medflow_ext_seal_v1:${SUPABASE_URL}:${SUPABASE_KEY}`;
  return crypto.createHash('sha256').update(secretSeed, 'utf8').digest();
}

function sealApiKey(rawKey: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKeySealCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(rawKey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

function unsealApiKey(sealed: string | undefined): string | null {
  if (!sealed || typeof sealed !== 'string') return null;
  const parts = sealed.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKeySealCipherKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return decrypted || null;
  } catch {
    return null;
  }
}

function cleanSpaceNFC(value: string | null | undefined): string {
  if (!value) return '';
  return String(value).normalize('NFC').replace(/\s+/g, ' ').trim();
}

function normalizeViText(value: string | null | undefined): string {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMachineCode(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = cleanSpaceNFC(raw).replace(/^'+/, '').trim();
  if (!s || s === '-1' || s === '-' || s.toLowerCase() === 'null') return '';
  if (s.includes('.')) {
    const parts = s.split('.').filter(Boolean);
    if (parts.length > 0) {
      s = parts[parts.length - 1];
    }
  }
  s = s.replace(/[-\s_]/g, '').toUpperCase();
  if (!s || (s === '1' && String(raw).includes('-1'))) return '';
  return s;
}

function timeStringToMinutes(time: string | undefined): number {
  if (!time) return 0;
  const parts = String(time).split(':');
  if (parts.length < 2) return 0;
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return h * 60 + m;
}

function calculateAge(dob: string): number | null {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age;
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

function resolveProcedureCategory(proc?: any): ProcedureCategory {
  if (proc?.category) return proc.category as ProcedureCategory;
  const pNorm = normalizeViText(proc?.name || '');
  if (
    pNorm.startsWith('di buong') ||
    pNorm.startsWith('kham vao vien') ||
    pNorm.startsWith('kham ra vien') ||
    pNorm.includes('hanh chinh')
  ) {
    return 'Hành chính';
  }
  return 'Lâm sàng';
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

// ============================================================================
// HTTP Helpers (CORS, Request URL/Body, JSON Response)
// ============================================================================
function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getHeaderString(req: IncomingMessage, key: string): string {
  const val = req.headers[key.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

function getEffectiveHosts(req: IncomingMessage): string[] {
  const hosts = new Set<string>();
  const headerKeys = ['x-forwarded-host', 'host', 'x-vercel-deployment-url'];
  for (const k of headerKeys) {
    const raw = req.headers[k];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const item of list) {
      for (const part of item.split(',')) {
        const trimmed = part.trim().toLowerCase();
        if (trimmed) hosts.add(trimmed);
      }
    }
  }
  return Array.from(hosts);
}

function isAllowedExtensionOrigin(origin: string | undefined, allowedHosts: string[]): boolean {
  if (!origin) return false;
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return true;
  if (/^moz-extension:\/\/[0-9a-f-]{8,64}$/i.test(origin)) return true;

  try {
    const parsed = new URL(origin);
    if (allowedHosts.includes(parsed.host.toLowerCase())) {
      return true;
    }
  } catch {
    return false;
  }

  const extraOrigins = (procEnv.MEDFLOW_ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return extraOrigins.includes(origin);
}

function isSameOriginAdminRequest(req: IncomingMessage): boolean {
  const effectiveHosts = getEffectiveHosts(req);
  const origin = getHeaderString(req, 'origin');
  const referer = getHeaderString(req, 'referer');

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (effectiveHosts.includes(originHost)) return true;
      const extraOrigins = (procEnv.MEDFLOW_ALLOWED_ORIGINS || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      return extraOrigins.includes(origin);
    } catch {
      return false;
    }
  }
  if (referer) {
    try {
      return effectiveHosts.includes(new URL(referer).host.toLowerCase());
    } catch {
      return false;
    }
  }
  return true;
}

function normalizeRequestRoute(req: IncomingMessage): { path: string; searchParams: URLSearchParams } {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const rewrittenParts = parsed.searchParams.getAll('__ext_path');

  let normalizedPath = parsed.pathname || '/';
  if (rewrittenParts.length > 0) {
    parsed.searchParams.delete('__ext_path');
    const cleanPath = rewrittenParts
      .map(part => part.replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/');
    normalizedPath = `/${cleanPath}`;
  } else if (normalizedPath === '/api/ext' || normalizedPath.startsWith('/api/ext/')) {
    const stripped = normalizedPath.slice('/api/ext'.length) || '/';
    normalizedPath = stripped.startsWith('/') ? stripped : `/${stripped}`;
  }

  if (normalizedPath.length > 1 && normalizedPath.endsWith('/')) {
    normalizedPath = normalizedPath.slice(0, -1);
  }

  return { path: normalizedPath || '/', searchParams: parsed.searchParams };
}

async function readJsonBody(req: IncomingMessage & { body?: any }): Promise<Record<string, any>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (!text.trim()) return {};
    return JSON.parse(text);
  }

  const MAX_BYTES = 1024 * 1024;
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
    total += buf.length;
    if (total > MAX_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

// ============================================================================
// Supabase Queries
// ============================================================================
async function fetchSupabaseTablePaged<T>(
  tableName: string,
  options?: {
    date?: string;
    startDate?: string;
    endDate?: string;
    likeIdPrefix?: string;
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

async function getLookupData() {
  const [patients, staff, dbProcedures, rawSnapshots] = await Promise.all([
    fetchSupabaseTablePaged<any>('patients'),
    fetchSupabaseTablePaged<any>('staff'),
    fetchSupabaseTablePaged<any>('procedures'),
    fetchSupabaseTablePaged<any>('templates', { likeIdPrefix: 'snap_' }),
  ]);

  const snapshots = rawSnapshots.map(s => ({
    ...s,
    id: String(s.id || '').replace(/^snap_/, ''),
  }));

  const procedures = dbProcedures.length > 0 ? dbProcedures : FALLBACK_PROCEDURES;

  return { patients, staff, procedures, snapshots };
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

async function verifyAdminSessionDigest(
  username: string,
  authDigest: string
): Promise<{ ok: boolean; status: number; error?: string; user?: any }> {
  const cleanUser = username.trim().toLowerCase();
  const cleanDigest = authDigest.trim().toLowerCase();
  if (!cleanUser || !/^[0-9a-f]{64}$/.test(cleanDigest)) {
    return {
      ok: false,
      status: 401,
      error: 'Phiên đăng nhập Quản trị viên không hợp lệ.',
    };
  }

  const dbUsers = await fetchSupabaseTablePaged<any>('users');
  const allUsersMap = new Map<string, any>();
  allUsersMap.set(DEFAULT_ADMIN_ACCOUNT.username.toLowerCase(), DEFAULT_ADMIN_ACCOUNT);
  dbUsers.forEach(u => {
    if (u?.username) {
      allUsersMap.set(String(u.username).trim().toLowerCase(), u);
    }
  });

  const matched = allUsersMap.get(cleanUser);
  if (!matched || !matched.password) {
    return {
      ok: false,
      status: 401,
      error: 'Không xác thực được tài khoản Quản trị viên.',
    };
  }

  if (matched.role !== 'ADMIN') {
    return {
      ok: false,
      status: 403,
      error: 'Chỉ tài khoản Quản trị viên (ADMIN) mới có quyền xem API.',
    };
  }

  const expectedDigest = sha256Hex(`${cleanUser}:${String(matched.password).trim()}`);
  if (!timingSafeStringEqual(cleanDigest, expectedDigest)) {
    return {
      ok: false,
      status: 401,
      error: 'Xác thực tài khoản Quản trị viên thất bại. Vui lòng đăng xuất và đăng nhập lại.',
    };
  }

  return { ok: true, status: 200, user: matched };
}

function extractApiKeyFromRequest(req: IncomingMessage): string {
  const headerKey = getHeaderString(req, 'x-api-key');
  if (headerKey.trim()) return headerKey.trim();
  const authHeader = getHeaderString(req, 'authorization');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

async function authenticateExtensionApiKey(
  req: IncomingMessage
): Promise<{ ok: boolean; status: number; error?: string }> {
  const suppliedKey = extractApiKeyFromRequest(req);
  if (!suppliedKey) {
    return {
      ok: false,
      status: 401,
      error: 'Thiếu API Key xác thực. Vui lòng gửi header X-API-Key hoặc Authorization: Bearer <key>.',
    };
  }

  const envKey = (procEnv.MEDFLOW_EXTENSION_API_KEY || '').trim();
  if (envKey) {
    if (!timingSafeStringEqual(suppliedKey, envKey)) {
      return { ok: false, status: 401, error: 'API Key không hợp lệ.' };
    }
    return { ok: true, status: 200 };
  }

  try {
    const storedCfg = await getStoredExtensionKeyConfig();
    if (!storedCfg) {
      return {
        ok: false,
        status: 503,
        error:
          'Chưa cấu hình API Key trên hệ thống. Quản trị viên cần tạo API Key trong MedFlow hoặc thiết lập MEDFLOW_EXTENSION_API_KEY.',
      };
    }

    const candidateHash = hashApiKeyWithSalt(suppliedKey, storedCfg.salt);
    if (!timingSafeStringEqual(candidateHash, storedCfg.keyHash)) {
      return { ok: false, status: 401, error: 'API Key không hợp lệ.' };
    }

    return { ok: true, status: 200 };
  } catch {
    return { ok: false, status: 500, error: 'Không thể xác thực API Key lúc này.' };
  }
}

// ============================================================================
// Domain Enrichment & Deviation Computation
// ============================================================================
function enrichAppointment(
  appt: any,
  patientMap: Map<string, any>,
  staffMap: Map<string, any>,
  procMap: Map<string, any>,
  deptMap: Map<string, DepartmentItem>,
  fallbackDeptId?: string
) {
  const pat = patientMap.get(appt.patientId);
  const proc = procMap.get(appt.procedureId);
  const mainSt = staffMap.get(appt.staffId);
  const asst1St = appt.assistant1Id ? staffMap.get(appt.assistant1Id) : undefined;
  const asst2St = appt.assistant2Id ? staffMap.get(appt.assistant2Id) : undefined;

  const ownerDeptId = fallbackDeptId || appt.deptId || proc?.deptId || '';
  const ownerDept = deptMap.get(ownerDeptId);
  const perfDeptId = proc?.deptId || appt.deptId || ownerDeptId;
  const perfDept = deptMap.get(perfDeptId);

  const procedureCategory = resolveProcedureCategory(proc);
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
    patientAge: pat?.dob ? calculateAge(pat.dob) : null,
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
  appt: any,
  targetDept: DepartmentItem | undefined,
  targetDeptId: string,
  procMap: Map<string, any>,
  patientMap: Map<string, any>,
  deptMap: Map<string, DepartmentItem>
): boolean {
  const proc = procMap.get(appt.procedureId);
  const procDeptId = proc?.deptId || appt.deptId;
  if (targetDept?.type === 'SUPPORT') {
    return procDeptId === targetDeptId || appt.deptId === targetDeptId;
  }
  if (appt.deptId === targetDeptId || procDeptId === targetDeptId) {
    return true;
  }
  const pat = patientMap.get(appt.patientId);
  if (pat && pat.admittedByDeptId === targetDeptId) {
    const perfDept = deptMap.get(procDeptId);
    if (perfDept?.type === 'SUPPORT' || !perfDept) {
      return true;
    }
  }
  return false;
}

function computeDepartmentSnapshotDeviations(
  currentDeptAppts: any[],
  baselineAppts: any[],
  patientMap: Map<string, any>,
  procMap: Map<string, any>,
  staffMap: Map<string, any>,
  deptMap: Map<string, DepartmentItem>,
  dept: DepartmentItem,
  date: string
) {
  const baselineMap = new Map<string, any>();
  baselineAppts.forEach(a => baselineMap.set(a.id, a));
  const currentMap = new Map<string, any>();
  currentDeptAppts.forEach(a => currentMap.set(a.id, a));

  const norm = (val: unknown) => (val === null || val === undefined ? '' : String(val).trim());
  const summaryByChangeType = { NEW: 0, MODIFIED: 0, DELETED: 0 };
  const summaryByCategory: Record<ProcedureCategory, number> = {
    'Lâm sàng': 0,
    'Cận lâm sàng': 0,
    'Hành chính': 0,
    'Khác': 0,
  };
  const changes: any[] = [];

  for (const appt of currentDeptAppts) {
    const baseline = baselineMap.get(appt.id);
    const currentPayload = enrichAppointment(appt, patientMap, staffMap, procMap, deptMap, dept.id);
    const procCat = currentPayload.procedureCategory;

    if (!baseline) {
      summaryByChangeType.NEW += 1;
      summaryByCategory[procCat] = (summaryByCategory[procCat] || 0) + 1;
      const changedFields = ['date', 'time', 'procedure', 'mainStaff'];
      if (appt.assistant1Id) changedFields.push('assistant1');
      if (appt.assistant2Id) changedFields.push('assistant2');
      if (appt.assignedMachineId) changedFields.push('machine');

      changes.push({
        appointmentId: appt.id,
        changeType: 'NEW',
        changeDetails: `Lịch trình mới được thêm/copy sang ngày ${formatIsoToDdMmYyyy(appt.date)}`,
        changedFields,
        executionDate: currentPayload.executionDate || date,
        executionDateDisplay: formatIsoToDdMmYyyy(currentPayload.executionDate || date),
        procedureName: currentPayload.procedureName,
        procedureCategory: procCat,
        procedureType: procCat,
        isAdministrative: procCat === 'Hành chính',
        isClinical: procCat === 'Lâm sàng' || procCat === 'Cận lâm sàng',
        patientId: appt.patientId,
        patientCode: currentPayload.patientCode,
        patientName: currentPayload.patientName,
        current: currentPayload,
        previous: null,
      });
    } else {
      const diffs: string[] = [];
      const changedFields: string[] = [];

      if (norm(appt.date) !== norm(baseline.date)) {
        changedFields.push('date');
        diffs.push(`Dời sang ngày ${formatIsoToDdMmYyyy(appt.date)} (từ ${formatIsoToDdMmYyyy(baseline.date)})`);
      }
      if (norm(appt.startTime) !== norm(baseline.startTime) || norm(appt.endTime) !== norm(baseline.endTime)) {
        changedFields.push('time');
        diffs.push(`Dời giờ (${baseline.startTime} ➔ ${appt.startTime})`);
      }
      if (norm(appt.procedureId) !== norm(baseline.procedureId)) {
        changedFields.push('procedure');
        const oldP = procMap.get(baseline.procedureId)?.name || 'Lịch trình cũ';
        const newP = procMap.get(appt.procedureId)?.name || 'Lịch trình mới';
        diffs.push(`Đổi lịch trình (${oldP} ➔ ${newP})`);
      }
      if (norm(appt.staffId) !== norm(baseline.staffId)) {
        changedFields.push('mainStaff');
        const oldS = staffMap.get(baseline.staffId)?.name || 'Chưa phân công';
        const newS = staffMap.get(appt.staffId)?.name || 'Chưa phân công';
        diffs.push(`Đổi Bác sĩ chính (${oldS} ➔ ${newS})`);
      }
      if (norm(appt.assistant1Id) !== norm(baseline.assistant1Id)) {
        changedFields.push('assistant1');
        const oldA1 = staffMap.get(baseline.assistant1Id)?.name || 'Không có';
        const newA1 = staffMap.get(appt.assistant1Id)?.name || 'Không có';
        diffs.push(`Đổi Phụ 1 (${oldA1} ➔ ${newA1})`);
      }
      if (norm(appt.assistant2Id) !== norm(baseline.assistant2Id)) {
        changedFields.push('assistant2');
        const oldA2 = staffMap.get(baseline.assistant2Id)?.name || 'Không có';
        const newA2 = staffMap.get(appt.assistant2Id)?.name || 'Không có';
        diffs.push(`Đổi Phụ 2 (${oldA2} ➔ ${newA2})`);
      }
      if (norm(appt.assignedMachineId) !== norm(baseline.assignedMachineId)) {
        changedFields.push('machine');
        const oldM = baseline.assignedMachineId ? `Thiết bị ${baseline.assignedMachineId}` : 'Chưa phân ca';
        const newM = appt.assignedMachineId ? `Thiết bị ${appt.assignedMachineId}` : 'Chưa phân ca';
        diffs.push(`Thay đổi thiết bị/phòng (${oldM} ➔ ${newM})`);
      }

      if (diffs.length > 0) {
        const previousPayload = enrichAppointment(baseline, patientMap, staffMap, procMap, deptMap, dept.id);
        summaryByChangeType.MODIFIED += 1;
        summaryByCategory[procCat] = (summaryByCategory[procCat] || 0) + 1;
        changes.push({
          appointmentId: appt.id,
          changeType: 'MODIFIED',
          changeDetails: diffs.join(', '),
          changedFields,
          executionDate: currentPayload.executionDate || date,
          executionDateDisplay: formatIsoToDdMmYyyy(currentPayload.executionDate || date),
          procedureName: currentPayload.procedureName,
          procedureCategory: procCat,
          procedureType: procCat,
          isAdministrative: procCat === 'Hành chính',
          isClinical: procCat === 'Lâm sàng' || procCat === 'Cận lâm sàng',
          patientId: appt.patientId,
          patientCode: currentPayload.patientCode,
          patientName: currentPayload.patientName,
          current: currentPayload,
          previous: previousPayload,
        });
      }
    }
  }

  for (const baseline of baselineAppts) {
    if (!currentMap.has(baseline.id)) {
      const previousPayload = enrichAppointment(baseline, patientMap, staffMap, procMap, deptMap, dept.id);
      const procCat = previousPayload.procedureCategory;
      summaryByChangeType.DELETED += 1;
      summaryByCategory[procCat] = (summaryByCategory[procCat] || 0) + 1;
      changes.push({
        appointmentId: baseline.id,
        changeType: 'DELETED',
        changeDetails: `Đã xóa lịch trình ngày ${formatIsoToDdMmYyyy(baseline.date)} (${baseline.startTime} - BS: ${previousPayload.mainStaffName || 'Không rõ'})`,
        changedFields: [],
        executionDate: previousPayload.executionDate || date,
        executionDateDisplay: formatIsoToDdMmYyyy(previousPayload.executionDate || date),
        procedureName: previousPayload.procedureName,
        procedureCategory: procCat,
        procedureType: procCat,
        isAdministrative: procCat === 'Hành chính',
        isClinical: procCat === 'Lâm sàng' || procCat === 'Cận lâm sàng',
        patientId: baseline.patientId,
        patientCode: previousPayload.patientCode,
        patientName: previousPayload.patientName,
        current: null,
        previous: previousPayload,
      });
    }
  }

  return {
    totalChanges: changes.length,
    summaryByChangeType,
    summaryByCategory,
    changes,
  };
}

// ============================================================================
// Main Unified HTTP Request Handler (Vercel Serverless + Local Node/Express)
// ============================================================================
export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse) {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const origin = getHeaderString(req, 'origin') || undefined;
    if (origin) {
      if (isAllowedExtensionOrigin(origin, getEffectiveHosts(req))) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
      } else if (req.method === 'OPTIONS') {
        return sendJson(res, 403, { ok: false, error: 'Origin không được phép truy cập.' });
      }
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const method = (req.method || 'GET').toUpperCase();
    const { path: routePath, searchParams } = normalizeRequestRoute(req);

    // ---------------------------------------------------------
    // 1. Admin Single Fixed Key Routes
    // ---------------------------------------------------------
    if (method === 'GET' && routePath === '/admin/status') {
      if (!isSameOriginAdminRequest(req)) {
        return sendJson(res, 403, { ok: false, error: 'Chỉ cho phép truy cập từ trang quản trị MedFlow.' });
      }
      try {
        const envKey = (procEnv.MEDFLOW_EXTENSION_API_KEY || '').trim();
        const storedCfg = await getStoredExtensionKeyConfig();
        return sendJson(res, 200, {
          ok: true,
          isConfigured: Boolean(envKey || storedCfg),
          locked: true,
          mode: envKey ? 'env' : storedCfg ? 'fixed' : 'unconfigured',
          envOverrideActive: Boolean(envKey),
          keyPrefix: envKey ? `${envKey.slice(0, 8)}...` : storedCfg?.keyPrefix || null,
          createdAt: storedCfg?.createdAt || null,
          createdBy: storedCfg?.createdBy || null,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Không thể kiểm tra trạng thái API Key từ cơ sở dữ liệu.' });
      }
    }

    if (method === 'POST' && routePath === '/admin/view') {
      if (!isSameOriginAdminRequest(req)) {
        return sendJson(res, 403, { ok: false, error: 'Chỉ cho phép truy cập từ trang quản trị MedFlow.' });
      }

      let body: Record<string, any>;
      try {
        body = await readJsonBody(req);
      } catch (err: any) {
        if (err?.message === 'PAYLOAD_TOO_LARGE') {
          return sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt quá kích thước cho phép.' });
        }
        return sendJson(res, 400, { ok: false, error: 'Dữ liệu JSON gửi lên không hợp lệ.' });
      }

      const username = typeof body?.username === 'string' ? body.username : '';
      const authDigest = typeof body?.authDigest === 'string' ? body.authDigest : '';

      try {
        const authResult = await verifyAdminSessionDigest(username, authDigest);
        if (!authResult.ok || !authResult.user) {
          return sendJson(res, authResult.status, { ok: false, error: authResult.error });
        }

        const envKey = (procEnv.MEDFLOW_EXTENSION_API_KEY || '').trim();
        if (envKey) {
          return sendJson(res, 200, {
            ok: true,
            locked: true,
            mode: 'env',
            apiKey: envKey,
            keyPrefix: `${envKey.slice(0, 8)}...`,
            createdAt: null,
            createdBy: 'Secrets Env',
          });
        }

        const storedCfg = await getStoredExtensionKeyConfig();
        const unsealed = storedCfg ? unsealApiKey(storedCfg.sealedKey) : null;
        if (storedCfg && unsealed) {
          return sendJson(res, 200, {
            ok: true,
            locked: true,
            mode: 'fixed',
            apiKey: unsealed,
            keyPrefix: storedCfg.keyPrefix,
            createdAt: storedCfg.createdAt,
            createdBy: storedCfg.createdBy,
          });
        }

        // First-time permanent initialization (never changes after creation)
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
          sealedKey: sealApiKey(rawKey),
          locked: true,
          createdAt: nowIso,
          createdBy: authResult.user.username,
          updatedAt: nowIso,
        };

        const { error } = await supabase.from('templates').upsert({
          id: EXT_KEY_DOC_ID,
          data: configPayload,
        });

        if (error) {
          return sendJson(res, 500, { ok: false, error: 'Không thể khởi tạo API Key cố định trên cơ sở dữ liệu.' });
        }

        return sendJson(res, 200, {
          ok: true,
          locked: true,
          mode: 'fixed',
          apiKey: rawKey,
          keyPrefix: configPayload.keyPrefix,
          createdAt: configPayload.createdAt,
          createdBy: configPayload.createdBy,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi tải API Key cố định.' });
      }
    }

    if (method === 'POST' && (routePath === '/admin/key/rotate' || routePath === '/admin/key/revoke')) {
      return sendJson(res, 403, {
        ok: false,
        error: 'API Key đã được cố định vĩnh viễn thành 1 khóa duy nhất và không thể thay đổi hay thu hồi.',
      });
    }

    // ---------------------------------------------------------
    // 2. Authenticated Read-Only Extension Endpoints
    // ---------------------------------------------------------
    if (method === 'GET' && routePath === '/health') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      try {
        const [apptCountRes, patCountRes, staffCountRes, procCountRes] = await Promise.all([
          supabase.from('appointments').select('id', { count: 'exact', head: true }),
          supabase.from('patients').select('id', { count: 'exact', head: true }),
          supabase.from('staff').select('id', { count: 'exact', head: true }),
          supabase.from('procedures').select('id', { count: 'exact', head: true }),
        ]);

        return sendJson(res, 200, {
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
        return sendJson(res, 500, { ok: false, error: 'Không thể kết nối cơ sở dữ liệu.' });
      }
    }

    if (method === 'GET' && routePath === '/meta') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      try {
        const { staff, procedures } = await getLookupData();
        const deptMap = new Map(DEPARTMENTS.map(d => [d.id, d]));

        const enrichedProcedures = procedures.map(p => {
          const category = resolveProcedureCategory(p);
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

        return sendJson(res, 200, {
          ok: true,
          serverTime: new Date().toISOString(),
          categories: ['Lâm sàng', 'Cận lâm sàng', 'Hành chính', 'Khác'],
          departments: DEPARTMENTS,
          procedures: enrichedProcedures,
          staff: enrichedStaff,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Không thể tải danh mục hệ thống.' });
      }
    }

    if (method === 'GET' && routePath === '/procedures') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      try {
        const dateRaw = (searchParams.get('date') || '').trim();
        const startDateRaw = (searchParams.get('startDate') || '').trim();
        const endDateRaw = (searchParams.get('endDate') || '').trim();

        if (dateRaw && !isValidIsoDate(dateRaw)) {
          return sendJson(res, 400, { ok: false, error: 'Tham số date phải có định dạng YYYY-MM-DD hợp lệ.' });
        }
        if (startDateRaw && !isValidIsoDate(startDateRaw)) {
          return sendJson(res, 400, { ok: false, error: 'Tham số startDate phải có định dạng YYYY-MM-DD hợp lệ.' });
        }
        if (endDateRaw && !isValidIsoDate(endDateRaw)) {
          return sendJson(res, 400, { ok: false, error: 'Tham số endDate phải có định dạng YYYY-MM-DD hợp lệ.' });
        }
        if (startDateRaw && endDateRaw && startDateRaw > endDateRaw) {
          return sendJson(res, 400, { ok: false, error: 'startDate không được lớn hơn endDate.' });
        }

        const deptId = sanitizeSafeIdentifier(searchParams.get('deptId'));
        const performingDeptId = sanitizeSafeIdentifier(searchParams.get('performingDeptId'));
        const patientId = sanitizeSafeIdentifier(searchParams.get('patientId'));
        const staffId = sanitizeSafeIdentifier(searchParams.get('staffId'));
        const procedureId = sanitizeSafeIdentifier(searchParams.get('procedureId'));
        if ([deptId, performingDeptId, patientId, staffId, procedureId].some(v => v === '')) {
          return sendJson(res, 400, { ok: false, error: 'Tham số định danh chứa ký tự không hợp lệ.' });
        }

        const patientCodeRaw = (searchParams.get('patientCode') || '').trim().slice(0, 64);
        const statusRaw = (searchParams.get('status') || '').trim();
        if (statusRaw && !['Scheduled', 'InProgress', 'Completed', 'Conflict'].includes(statusRaw)) {
          return sendJson(res, 400, { ok: false, error: 'Tham số status không hợp lệ.' });
        }

        const categoryFilter = parseCategoryFilter(searchParams.get('category'));
        if (categoryFilter && categoryFilter.size === 0) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Tham số category chỉ nhận: Lâm sàng, Cận lâm sàng, Hành chính, Khác (hoặc clinical, administrative).',
          });
        }

        const machineCodeFilter = normalizeMachineCode((searchParams.get('machineCode') || '').trim().slice(0, 32));
        const searchNorm = normalizeViText((searchParams.get('search') || '').trim().slice(0, 100));
        const includeDeletedRaw = searchParams.get('includeDeleted');
        const includeDeleted = includeDeletedRaw === 'true' || includeDeletedRaw === '1';

        const parsedPage = Number.parseInt(searchParams.get('page') || '1', 10);
        const parsedLimit = Number.parseInt(searchParams.get('limit') || '500', 10);
        const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
        const limit = Number.isFinite(parsedLimit) ? Math.min(2000, Math.max(1, parsedLimit)) : 500;

        const [{ patients, staff, procedures }, rawAppointments] = await Promise.all([
          getLookupData(),
          fetchSupabaseTablePaged<any>('appointments', {
            date: dateRaw || undefined,
            startDate: !dateRaw && startDateRaw ? startDateRaw : undefined,
            endDate: !dateRaw && endDateRaw ? endDateRaw : undefined,
          }),
        ]);

        const patientMap = new Map<string, any>(patients.map(p => [p.id, p]));
        const staffMap = new Map<string, any>(staff.map(s => [s.id, s]));
        const procMap = new Map<string, any>(procedures.map(p => [p.id, p]));
        const deptMap = new Map<string, DepartmentItem>(DEPARTMENTS.map(d => [d.id, d]));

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

        const enrichedAll: any[] = [];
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

        return sendJson(res, 200, {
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
        return sendJson(res, 500, { ok: false, error: 'Không thể truy vấn danh sách thủ thuật.' });
      }
    }

    if (method === 'GET' && routePath === '/procedures/changes') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      try {
        const dateRaw = (searchParams.get('date') || '').trim() || getTodayVnIso();
        if (!isValidIsoDate(dateRaw)) {
          return sendJson(res, 400, { ok: false, error: 'Tham số date phải có định dạng YYYY-MM-DD hợp lệ.' });
        }

        const deptId = sanitizeSafeIdentifier(searchParams.get('deptId'));
        if (deptId === '') {
          return sendJson(res, 400, { ok: false, error: 'Tham số deptId không hợp lệ.' });
        }

        const [{ patients, staff, procedures, snapshots }, dayAppointments] = await Promise.all([
          getLookupData(),
          fetchSupabaseTablePaged<any>('appointments', { date: dateRaw }),
        ]);

        const targetDepts = deptId ? DEPARTMENTS.filter(d => d.id === deptId) : DEPARTMENTS;
        if (deptId && targetDepts.length === 0) {
          return sendJson(res, 404, { ok: false, error: 'Không tìm thấy khoa yêu cầu.' });
        }

        const patientMap = new Map<string, any>(patients.map(p => [p.id, p]));
        const staffMap = new Map<string, any>(staff.map(s => [s.id, s]));
        const procMap = new Map<string, any>(procedures.map(p => [p.id, p]));
        const deptMap = new Map<string, DepartmentItem>(DEPARTMENTS.map(d => [d.id, d]));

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

            const snapAppts = (snap.appointments || []).filter((a: any) => a && !a.isDeleted);
            const computed = computeDepartmentSnapshotDeviations(
              deptDayAppts,
              snapAppts,
              patientMap,
              procMap,
              staffMap,
              deptMap,
              dept,
              dateRaw
            );

            return {
              deptId: dept.id,
              deptName: dept.name,
              hasSnapshot: true,
              snapshotCreatedAt: snap.createdAt || null,
              snapshotCreatedBy: snap.createdBy || null,
              totalChanges: computed.totalChanges,
              summaryByChangeType: computed.summaryByChangeType,
              summaryByCategory: computed.summaryByCategory,
              changes: computed.changes,
            };
          })
          .filter(Boolean);

        return sendJson(res, 200, {
          ok: true,
          serverTime: new Date().toISOString(),
          executionDate: dateRaw,
          executionDateDisplay: formatIsoToDdMmYyyy(dateRaw),
          departments: departmentsResult,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Không thể tính toán biến động thủ thuật.' });
      }
    }

    if (method === 'GET' && routePath === '/patients') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      try {
        const deptId = sanitizeSafeIdentifier(searchParams.get('deptId'));
        if (deptId === '') {
          return sendJson(res, 400, { ok: false, error: 'Tham số deptId không hợp lệ.' });
        }

        const statusRaw = (searchParams.get('status') || '').trim();
        const searchNorm = normalizeViText((searchParams.get('search') || '').trim().slice(0, 100));

        const parsedPage = Number.parseInt(searchParams.get('page') || '1', 10);
        const parsedLimit = Number.parseInt(searchParams.get('limit') || '500', 10);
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
        const items = sorted.slice(offset, offset + limit).map(p => ({
          ...p,
          age: p.dob ? calculateAge(p.dob) : null,
          admittedByDeptName: p.admittedByDeptId
            ? deptMap.get(p.admittedByDeptId)?.name || p.admittedByDeptId
            : '',
        }));

        return sendJson(res, 200, {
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
        return sendJson(res, 500, { ok: false, error: 'Không thể tải danh sách bệnh nhân.' });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'Endpoint API Extension không tồn tại.' });
  } catch {
    return sendJson(res, 500, { ok: false, error: 'Lỗi xử lý nội bộ trên máy chủ API.' });
  }
}
