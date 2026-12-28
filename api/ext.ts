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
const EXT_WRITE_KEY_PREFIX = 'sys_ext_write_key_';
const VALID_APPOINTMENT_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CONFLICT'] as const;
const LEGACY_STATUS_MAP: Record<string, (typeof VALID_APPOINTMENT_STATUSES)[number]> = {
  Scheduled: 'PENDING',
  InProgress: 'IN_PROGRESS',
  Completed: 'COMPLETED',
  Conflict: 'CONFLICT',
};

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

interface StoredScopedWriteKeyConfig {
  id: string;
  scope: string; // 'admin' | deptId
  scopeType: 'admin' | 'department';
  deptId: string | null;
  keyId: string;
  keyPrefix: string;
  keyHash: string;
  salt: string;
  sealedKey: string;
  locked: boolean;
  version: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  rotatedAt?: string | null;
  rotatedBy?: string | null;
  lockedAt?: string | null;
  lockedBy?: string | null;
}

interface AuthContext {
  ok: boolean;
  status: number;
  error?: string;
  keyType?: 'readonly' | 'write_department' | 'write_admin';
  canWrite?: boolean;
  scope?: string;
  deptId?: string | null;
  keyPrefix?: string;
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

function isValidHHmm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isValidWriteScope(scope: string): boolean {
  if (scope === 'admin') return true;
  return DEPARTMENTS.some(d => d.id === scope);
}

function getWriteKeyDocId(scope: string): string {
  return `${EXT_WRITE_KEY_PREFIX}${scope}`;
}

function parseWriteKeyScope(rawKey: string): string | null {
  const match = rawKey.match(/^mf_rw_(admin|dept_[a-z0-9]+)_[0-9a-f]{32,64}$/);
  if (!match) return null;
  const candidateScope = match[1];
  return isValidWriteScope(candidateScope) ? candidateScope : null;
}

function generateWriteApiKey(scope: string): string {
  const bytes = scope === 'admin' ? 24 : 20;
  return `mf_rw_${scope}_${crypto.randomBytes(bytes).toString('hex')}`;
}

function formatWriteKeyPrefix(rawKey: string): string {
  return `${rawKey.slice(0, 18)}...`;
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

async function getStoredWriteKeyConfig(scope: string): Promise<StoredScopedWriteKeyConfig | null> {
  if (!isValidWriteScope(scope)) return null;
  const { data, error } = await supabase
    .from('templates')
    .select('id, data')
    .eq('id', getWriteKeyDocId(scope))
    .maybeSingle();

  if (error || !data || !data.data || typeof data.data !== 'object') {
    return null;
  }

  const cfg = { ...(data.data as any), id: data.id } as StoredScopedWriteKeyConfig;
  if (!cfg.keyHash || !cfg.salt || !cfg.scope) {
    return null;
  }
  return cfg;
}

async function listAllStoredWriteKeyConfigs(): Promise<Map<string, StoredScopedWriteKeyConfig>> {
  const map = new Map<string, StoredScopedWriteKeyConfig>();
  const { data, error } = await supabase
    .from('templates')
    .select('id, data')
    .like('id', `${EXT_WRITE_KEY_PREFIX}%`);

  if (error || !Array.isArray(data)) {
    return map;
  }

  for (const row of data) {
    if (!row?.data || typeof row.data !== 'object') continue;
    const cfg = { ...(row.data as any), id: row.id } as StoredScopedWriteKeyConfig;
    if (cfg.scope && isValidWriteScope(cfg.scope) && cfg.keyHash && cfg.salt) {
      map.set(cfg.scope, cfg);
    }
  }
  return map;
}

function serializeWriteKeyForAdmin(scope: string, cfg: StoredScopedWriteKeyConfig | null, includeSecret = true) {
  const isAdminScope = scope === 'admin';
  const dept = isAdminScope ? null : DEPARTMENTS.find(d => d.id === scope) || null;
  if (!cfg) {
    return {
      scope,
      scopeType: isAdminScope ? 'admin' : 'department',
      deptId: isAdminScope ? null : scope,
      label: isAdminScope ? 'Quản trị (Tất cả các khoa)' : dept?.name || scope,
      deptType: dept?.type || null,
      exists: false,
      locked: false,
      version: 0,
      keyPrefix: null,
      apiKey: null,
      createdAt: null,
      createdBy: null,
      updatedAt: null,
      updatedBy: null,
      rotatedAt: null,
      rotatedBy: null,
      lockedAt: null,
      lockedBy: null,
    };
  }

  return {
    scope: cfg.scope,
    scopeType: cfg.scopeType,
    deptId: cfg.deptId,
    label: isAdminScope ? 'Quản trị (Tất cả các khoa)' : dept?.name || scope,
    deptType: dept?.type || null,
    exists: true,
    locked: Boolean(cfg.locked),
    version: cfg.version || 1,
    keyPrefix: cfg.keyPrefix,
    apiKey: includeSecret ? unsealApiKey(cfg.sealedKey) : null,
    createdAt: cfg.createdAt || null,
    createdBy: cfg.createdBy || null,
    updatedAt: cfg.updatedAt || null,
    updatedBy: cfg.updatedBy || null,
    rotatedAt: cfg.rotatedAt || null,
    rotatedBy: cfg.rotatedBy || null,
    lockedAt: cfg.lockedAt || null,
    lockedBy: cfg.lockedBy || null,
  };
}

function buildAuthScopePayload(auth: AuthContext) {
  const dept = auth.deptId ? DEPARTMENTS.find(d => d.id === auth.deptId) : null;
  return {
    keyType: auth.keyType || 'readonly',
    canWrite: Boolean(auth.canWrite),
    scope: auth.scope || 'readonly_all',
    deptId: auth.deptId || null,
    deptName: dept ? dept.name : auth.canWrite ? 'Tất cả các khoa' : 'Tất cả các khoa (Chỉ đọc)',
    permissions: auth.canWrite ? ['read', 'write'] : ['read'],
  };
}

async function authenticateExtensionApiKey(req: IncomingMessage): Promise<AuthContext> {
  const suppliedKey = extractApiKeyFromRequest(req);
  if (!suppliedKey) {
    return {
      ok: false,
      status: 401,
      error: 'Thiếu API Key xác thực. Vui lòng gửi header X-API-Key hoặc Authorization: Bearer <key>.',
    };
  }

  // 1) Check Scoped Write API Keys (per-department or admin-all-departments)
  if (suppliedKey.startsWith('mf_rw_')) {
    const scope = parseWriteKeyScope(suppliedKey);
    if (!scope) {
      return { ok: false, status: 401, error: 'API chỉnh sửa không đúng định dạng hoặc không hợp lệ.' };
    }
    try {
      const writeCfg = await getStoredWriteKeyConfig(scope);
      if (!writeCfg) {
        return { ok: false, status: 401, error: 'API chỉnh sửa không tồn tại hoặc đã bị thay đổi.' };
      }
      const candidateHash = hashApiKeyWithSalt(suppliedKey, writeCfg.salt);
      if (!timingSafeStringEqual(candidateHash, writeCfg.keyHash)) {
        return { ok: false, status: 401, error: 'API chỉnh sửa không hợp lệ (có thể đã được làm mới khóa mới).' };
      }
      if (writeCfg.locked) {
        return {
          ok: false,
          status: 403,
          error: 'API chỉnh sửa này hiện đang bị Quản trị viên tạm khóa.',
        };
      }
      return {
        ok: true,
        status: 200,
        keyType: scope === 'admin' ? 'write_admin' : 'write_department',
        canWrite: true,
        scope,
        deptId: scope === 'admin' ? null : scope,
        keyPrefix: writeCfg.keyPrefix,
      };
    } catch {
      return { ok: false, status: 500, error: 'Không thể xác thực API chỉnh sửa lúc này.' };
    }
  }

  // 2) Fallback: Fixed Read-Only Key (existing behavior, 100% unchanged)
  const envKey = (procEnv.MEDFLOW_EXTENSION_API_KEY || '').trim();
  if (envKey) {
    if (!timingSafeStringEqual(suppliedKey, envKey)) {
      return { ok: false, status: 401, error: 'API Key không hợp lệ.' };
    }
    return {
      ok: true,
      status: 200,
      keyType: 'readonly',
      canWrite: false,
      scope: 'readonly_all',
      deptId: null,
      keyPrefix: `${envKey.slice(0, 8)}...`,
    };
  }

  try {
    const storedCfg = await getStoredExtensionKeyConfig();
    if (!storedCfg) {
      return {
        ok: false,
        status: 503,
        error:
          'Chưa cấu hình API Key trên hệ thống. Quản trị viên cần mở API Extension trong MedFlow hoặc thiết lập MEDFLOW_EXTENSION_API_KEY.',
      };
    }

    const candidateHash = hashApiKeyWithSalt(suppliedKey, storedCfg.salt);
    if (!timingSafeStringEqual(candidateHash, storedCfg.keyHash)) {
      return { ok: false, status: 401, error: 'API Key không hợp lệ.' };
    }

    return {
      ok: true,
      status: 200,
      keyType: 'readonly',
      canWrite: false,
      scope: 'readonly_all',
      deptId: null,
      keyPrefix: storedCfg.keyPrefix,
    };
  } catch {
    return { ok: false, status: 500, error: 'Không thể xác thực API Key lúc này.' };
  }
}

function checkWritePermissionForDepartment(
  auth: AuthContext,
  targetDeptId: string
): { ok: boolean; status: number; error?: string } {
  if (!auth.canWrite) {
    return {
      ok: false,
      status: 403,
      error: 'API Key chỉ đọc không có quyền tạo, chỉnh sửa hoặc xóa thủ thuật. Vui lòng dùng API chỉnh sửa.',
    };
  }
  if (!DEPARTMENTS.some(d => d.id === targetDeptId)) {
    return {
      ok: false,
      status: 400,
      error: `Mã khoa "${targetDeptId}" không hợp lệ.`,
    };
  }
  if (auth.deptId && targetDeptId !== auth.deptId) {
    const allowedName = DEPARTMENTS.find(d => d.id === auth.deptId)?.name || auth.deptId;
    const requestedName = DEPARTMENTS.find(d => d.id === targetDeptId)?.name || targetDeptId;
    return {
      ok: false,
      status: 403,
      error: `API này chỉ được phép chỉnh sửa thủ thuật của ${allowedName}, không được phép thao tác trên ${requestedName}.`,
    };
  }
  return { ok: true, status: 200 };
}

function sanitizeOptionalNumber(raw: unknown): { ok: boolean; value?: number | null } {
  if (raw === undefined) return { ok: true };
  if (raw === null || raw === '') return { ok: true, value: null };
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < -1440 || n > 1440) {
    return { ok: false };
  }
  return { ok: true, value: Math.round(n) };
}

function sanitizeOptionalStringId(raw: unknown, maxLen = 80): { ok: boolean; value?: string | null } {
  if (raw === undefined) return { ok: true };
  if (raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > maxLen || !/^[a-zA-Z0-9_.\-/: ]+$/.test(trimmed)) {
    return { ok: false };
  }
  return { ok: true, value: trimmed };
}

async function fetchAppointmentById(id: string): Promise<any | null> {
  const { data, error } = await supabase
    .from('appointments')
    .select('id, data')
    .eq('id', id)
    .maybeSingle();

  if (error || !data || !data.data || typeof data.data !== 'object') {
    return null;
  }
  return { ...(data.data as any), id: data.id };
}

async function verifyEntityExists(table: 'patients' | 'staff' | 'procedures', id: string): Promise<boolean> {
  if (table === 'procedures' && FALLBACK_PROCEDURES.some(p => p.id === id)) {
    return true;
  }
  const { data, error } = await supabase
    .from(table)
    .select('id')
    .eq('id', id)
    .maybeSingle();
  return !error && Boolean(data?.id);
}

interface ValidatedAppointmentOpResult {
  ok: boolean;
  status: number;
  error?: string;
  action: 'create' | 'update' | 'delete' | 'restore';
  id?: string;
  appointment?: any;
  raw?: any;
  current?: any;
}

async function executeAppointmentWriteOp(params: {
  action: 'create' | 'update' | 'delete' | 'restore';
  id?: string;
  payload?: Record<string, any>;
  expectedUpdatedAt?: string;
  auth: AuthContext;
  lookups?: {
    patientMap: Map<string, any>;
    staffMap: Map<string, any>;
    procMap: Map<string, any>;
    deptMap: Map<string, DepartmentItem>;
  };
}): Promise<ValidatedAppointmentOpResult> {
  const { action, payload = {}, expectedUpdatedAt, auth } = params;
  if (!auth.canWrite) {
    return {
      ok: false,
      status: 403,
      action,
      error: 'API Key chỉ đọc không có quyền chỉnh sửa thủ thuật.',
    };
  }

  const getMaps = async () => {
    if (params.lookups) return params.lookups;
    const { patients, staff, procedures } = await getLookupData();
    return {
      patientMap: new Map<string, any>(patients.map(p => [p.id, p])),
      staffMap: new Map<string, any>(staff.map(s => [s.id, s])),
      procMap: new Map<string, any>(procedures.map(p => [p.id, p])),
      deptMap: new Map<string, DepartmentItem>(DEPARTMENTS.map(d => [d.id, d])),
    };
  };

  const nowIso = new Date().toISOString();

  if (action === 'create') {
    const rawDeptId = typeof payload.deptId === 'string' && payload.deptId.trim()
      ? payload.deptId.trim()
      : (auth.deptId || '');
    if (!rawDeptId) {
      return { ok: false, status: 400, action, error: 'Thiếu trường deptId (khoa sở hữu thủ thuật).' };
    }
    const perm = checkWritePermissionForDepartment(auth, rawDeptId);
    if (!perm.ok) return { ok: false, status: perm.status, action, error: perm.error };

    const patientIdCheck = sanitizeOptionalStringId(payload.patientId, 80);
    const procedureIdCheck = sanitizeOptionalStringId(payload.procedureId, 80);
    const staffIdCheck = sanitizeOptionalStringId(payload.staffId, 80);
    if (!patientIdCheck.ok || !patientIdCheck.value || !procedureIdCheck.ok || !procedureIdCheck.value || !staffIdCheck.ok || !staffIdCheck.value) {
      return { ok: false, status: 400, action, error: 'Thiếu hoặc sai định dạng patientId, procedureId hoặc staffId.' };
    }

    const dateStr = typeof payload.date === 'string' ? payload.date.trim() : '';
    const startTimeStr = typeof payload.startTime === 'string' ? payload.startTime.trim() : '';
    const endTimeStr = typeof payload.endTime === 'string' ? payload.endTime.trim() : '';
    if (!isValidIsoDate(dateStr)) {
      return { ok: false, status: 400, action, error: 'Trường date phải đúng định dạng YYYY-MM-DD.' };
    }
    if (!isValidHHmm(startTimeStr) || !isValidHHmm(endTimeStr)) {
      return { ok: false, status: 400, action, error: 'startTime và endTime phải đúng định dạng HH:mm.' };
    }
    if (timeStringToMinutes(endTimeStr) < timeStringToMinutes(startTimeStr)) {
      return { ok: false, status: 400, action, error: 'endTime không được nhỏ hơn startTime.' };
    }

    const assistant1Check = sanitizeOptionalStringId(payload.assistant1Id, 80);
    const assistant2Check = sanitizeOptionalStringId(payload.assistant2Id, 80);
    const machineCheck = sanitizeOptionalStringId(payload.assignedMachineId, 64);
    const shiftCheck = sanitizeOptionalStringId(payload.machineShiftId, 80);
    const durationOptCheck = sanitizeOptionalStringId(payload.selectedDurationOptionId, 80);
    const templateIdCheck = sanitizeOptionalStringId(payload.templateId, 80);
    if (!assistant1Check.ok || !assistant2Check.ok || !machineCheck.ok || !shiftCheck.ok || !durationOptCheck.ok || !templateIdCheck.ok) {
      return { ok: false, status: 400, action, error: 'Một hoặc nhiều trường mã liên kết chứa ký tự không hợp lệ.' };
    }

    let statusVal: string = 'PENDING';
    if (payload.status !== undefined && payload.status !== null && payload.status !== '') {
      const sRaw = String(payload.status).trim();
      const mapped = LEGACY_STATUS_MAP[sRaw] || sRaw;
      if (!(VALID_APPOINTMENT_STATUSES as readonly string[]).includes(mapped)) {
        return { ok: false, status: 400, action, error: 'Trường status chỉ nhận: PENDING, IN_PROGRESS, COMPLETED, CONFLICT.' };
      }
      statusVal = mapped;
    }

    let notesVal: string | null = null;
    if (payload.notes !== undefined && payload.notes !== null) {
      if (typeof payload.notes !== 'string') {
        return { ok: false, status: 400, action, error: 'Trường notes phải là chuỗi văn bản.' };
      }
      notesVal = payload.notes.slice(0, 1000);
    }

    const [patientExists, procExists, staffExists, asst1Exists, asst2Exists] = await Promise.all([
      verifyEntityExists('patients', patientIdCheck.value),
      verifyEntityExists('procedures', procedureIdCheck.value),
      verifyEntityExists('staff', staffIdCheck.value),
      assistant1Check.value ? verifyEntityExists('staff', assistant1Check.value) : Promise.resolve(true),
      assistant2Check.value ? verifyEntityExists('staff', assistant2Check.value) : Promise.resolve(true),
    ]);
    if (!patientExists) return { ok: false, status: 400, action, error: `Không tìm thấy bệnh nhân "${patientIdCheck.value}".` };
    if (!procExists) return { ok: false, status: 400, action, error: `Không tìm thấy thủ thuật "${procedureIdCheck.value}".` };
    if (!staffExists) return { ok: false, status: 400, action, error: `Không tìm thấy nhân sự chính "${staffIdCheck.value}".` };
    if (!asst1Exists) return { ok: false, status: 400, action, error: `Không tìm thấy người phụ 1 "${assistant1Check.value}".` };
    if (!asst2Exists) return { ok: false, status: 400, action, error: `Không tìm thấy người phụ 2 "${assistant2Check.value}".` };

    let newId = `appt_ext_${crypto.randomBytes(6).toString('hex')}`;
    if (params.id && params.id.trim()) {
      const safeCustomId = sanitizeSafeIdentifier(params.id.trim(), 80);
      if (!safeCustomId) {
        return { ok: false, status: 400, action, error: 'Mã thủ thuật (id) chứa ký tự không hợp lệ.' };
      }
      const dup = await fetchAppointmentById(safeCustomId);
      if (dup) {
        return { ok: false, status: 409, action, error: `Mã thủ thuật "${safeCustomId}" đã tồn tại.` };
      }
      newId = safeCustomId;
    }

    const record: Record<string, any> = {
      id: newId,
      patientId: patientIdCheck.value,
      staffId: staffIdCheck.value,
      assistant1Id: assistant1Check.value ?? null,
      assistant2Id: assistant2Check.value ?? null,
      procedureId: procedureIdCheck.value,
      deptId: rawDeptId,
      date: dateStr,
      startTime: startTimeStr,
      endTime: endTimeStr,
      status: statusVal,
      notes: notesVal,
      assignedMachineId: machineCheck.value ?? null,
      machineShiftId: shiftCheck.value ?? null,
      isDeleted: false,
      updatedAt: nowIso,
    };

    if (templateIdCheck.value) record.templateId = templateIdCheck.value;
    if (durationOptCheck.value) record.selectedDurationOptionId = durationOptCheck.value;
    if (typeof payload.allowSameAssistant === 'boolean') record.allowSameAssistant = payload.allowSameAssistant;
    if (typeof payload.needsAssistant1 === 'boolean') record.needsAssistant1 = payload.needsAssistant1;
    if (typeof payload.needsAssistant2 === 'boolean') record.needsAssistant2 = payload.needsAssistant2;
    if (typeof payload.isPriority === 'boolean') record.isPriority = payload.isPriority;

    for (const numField of ['mainBusyStart', 'mainBusyEnd', 'asst1BusyStart', 'asst1BusyEnd', 'asst2BusyStart', 'asst2BusyEnd', 'restMinutes'] as const) {
      const checked = sanitizeOptionalNumber(payload[numField]);
      if (!checked.ok) return { ok: false, status: 400, action, error: `Trường ${numField} không hợp lệ.` };
      if (checked.value !== undefined && checked.value !== null) record[numField] = checked.value;
    }

    const { error } = await supabase.from('appointments').upsert({ id: newId, data: record });
    if (error) {
      return { ok: false, status: 500, action, error: 'Không thể lưu thủ thuật mới vào cơ sở dữ liệu.' };
    }

    const maps = await getMaps();
    return {
      ok: true,
      status: 201,
      action,
      id: newId,
      appointment: enrichAppointment(record, maps.patientMap, maps.staffMap, maps.procMap, maps.deptMap, rawDeptId),
      raw: record,
    };
  }

  // Actions requiring an existing appointment ID: update, delete, restore
  const targetId = sanitizeSafeIdentifier(params.id || '', 80);
  if (!targetId) {
    return { ok: false, status: 400, action, error: 'Thiếu hoặc sai định dạng mã thủ thuật (appointmentId).' };
  }

  const existing = await fetchAppointmentById(targetId);
  if (!existing) {
    return { ok: false, status: 404, action, error: `Không tìm thấy thủ thuật "${targetId}".` };
  }

  const existingPerm = checkWritePermissionForDepartment(auth, existing.deptId || '');
  if (!existingPerm.ok) {
    return { ok: false, status: existingPerm.status, action, error: existingPerm.error };
  }

  const expectedTs = typeof expectedUpdatedAt === 'string' && expectedUpdatedAt.trim()
    ? expectedUpdatedAt.trim()
    : (typeof payload.expectedUpdatedAt === 'string' ? payload.expectedUpdatedAt.trim() : '');
  if (expectedTs && existing.updatedAt && existing.updatedAt !== expectedTs) {
    const maps = await getMaps();
    return {
      ok: false,
      status: 409,
      action,
      id: targetId,
      error: 'Thủ thuật này đã được cập nhật mới hơn trên MedFlow. Vui lòng đồng bộ lại trước khi ghi đè.',
      current: enrichAppointment(existing, maps.patientMap, maps.staffMap, maps.procMap, maps.deptMap, existing.deptId),
    };
  }

  if (action === 'delete' || action === 'restore') {
    const updatedRecord = {
      ...existing,
      id: targetId,
      isDeleted: action === 'delete',
      updatedAt: nowIso,
    };
    const { error } = await supabase.from('appointments').upsert({ id: targetId, data: updatedRecord });
    if (error) {
      return {
        ok: false,
        status: 500,
        action,
        id: targetId,
        error: action === 'delete' ? 'Không thể xóa mềm thủ thuật.' : 'Không thể khôi phục thủ thuật.',
      };
    }
    const maps = await getMaps();
    return {
      ok: true,
      status: 200,
      action,
      id: targetId,
      appointment: enrichAppointment(updatedRecord, maps.patientMap, maps.staffMap, maps.procMap, maps.deptMap, updatedRecord.deptId),
      raw: updatedRecord,
    };
  }

  // action === 'update' (strict allowlist field merging)
  const nextRecord: Record<string, any> = { ...existing, id: targetId };

  if (payload.deptId !== undefined) {
    const nextDeptId = typeof payload.deptId === 'string' ? payload.deptId.trim() : '';
    const nextPerm = checkWritePermissionForDepartment(auth, nextDeptId);
    if (!nextPerm.ok) return { ok: false, status: nextPerm.status, action, id: targetId, error: nextPerm.error };
    nextRecord.deptId = nextDeptId;
  }

  if (payload.date !== undefined) {
    const d = typeof payload.date === 'string' ? payload.date.trim() : '';
    if (!isValidIsoDate(d)) return { ok: false, status: 400, action, id: targetId, error: 'Trường date phải đúng định dạng YYYY-MM-DD.' };
    nextRecord.date = d;
  }

  if (payload.startTime !== undefined) {
    const st = typeof payload.startTime === 'string' ? payload.startTime.trim() : '';
    if (!isValidHHmm(st)) return { ok: false, status: 400, action, id: targetId, error: 'Trường startTime phải đúng định dạng HH:mm.' };
    nextRecord.startTime = st;
  }

  if (payload.endTime !== undefined) {
    const et = typeof payload.endTime === 'string' ? payload.endTime.trim() : '';
    if (!isValidHHmm(et)) return { ok: false, status: 400, action, id: targetId, error: 'Trường endTime phải đúng định dạng HH:mm.' };
    nextRecord.endTime = et;
  }

  if (timeStringToMinutes(nextRecord.endTime) < timeStringToMinutes(nextRecord.startTime)) {
    return { ok: false, status: 400, action, id: targetId, error: 'endTime không được nhỏ hơn startTime.' };
  }

  if (payload.patientId !== undefined) {
    const pCheck = sanitizeOptionalStringId(payload.patientId, 80);
    if (!pCheck.ok || !pCheck.value) return { ok: false, status: 400, action, id: targetId, error: 'patientId không hợp lệ.' };
    if (pCheck.value !== existing.patientId && !(await verifyEntityExists('patients', pCheck.value))) {
      return { ok: false, status: 400, action, id: targetId, error: `Không tìm thấy bệnh nhân "${pCheck.value}".` };
    }
    nextRecord.patientId = pCheck.value;
  }

  if (payload.procedureId !== undefined) {
    const prCheck = sanitizeOptionalStringId(payload.procedureId, 80);
    if (!prCheck.ok || !prCheck.value) return { ok: false, status: 400, action, id: targetId, error: 'procedureId không hợp lệ.' };
    if (prCheck.value !== existing.procedureId && !(await verifyEntityExists('procedures', prCheck.value))) {
      return { ok: false, status: 400, action, id: targetId, error: `Không tìm thấy thủ thuật "${prCheck.value}".` };
    }
    nextRecord.procedureId = prCheck.value;
  }

  if (payload.staffId !== undefined) {
    const sCheck = sanitizeOptionalStringId(payload.staffId, 80);
    if (!sCheck.ok || !sCheck.value) return { ok: false, status: 400, action, id: targetId, error: 'staffId không hợp lệ.' };
    if (sCheck.value !== existing.staffId && !(await verifyEntityExists('staff', sCheck.value))) {
      return { ok: false, status: 400, action, id: targetId, error: `Không tìm thấy nhân sự chính "${sCheck.value}".` };
    }
    nextRecord.staffId = sCheck.value;
  }

  for (const aField of ['assistant1Id', 'assistant2Id'] as const) {
    if (payload[aField] !== undefined) {
      const aCheck = sanitizeOptionalStringId(payload[aField], 80);
      if (!aCheck.ok) return { ok: false, status: 400, action, id: targetId, error: `Trường ${aField} không hợp lệ.` };
      if (aCheck.value && aCheck.value !== existing[aField] && !(await verifyEntityExists('staff', aCheck.value))) {
        return { ok: false, status: 400, action, id: targetId, error: `Không tìm thấy nhân sự "${aCheck.value}".` };
      }
      nextRecord[aField] = aCheck.value ?? null;
    }
  }

  if (payload.assignedMachineId !== undefined) {
    const mCheck = sanitizeOptionalStringId(payload.assignedMachineId, 64);
    if (!mCheck.ok) return { ok: false, status: 400, action, id: targetId, error: 'Trường assignedMachineId không hợp lệ.' };
    nextRecord.assignedMachineId = mCheck.value ?? null;
  }

  if (payload.machineShiftId !== undefined) {
    const shCheck = sanitizeOptionalStringId(payload.machineShiftId, 80);
    if (!shCheck.ok) return { ok: false, status: 400, action, id: targetId, error: 'Trường machineShiftId không hợp lệ.' };
    nextRecord.machineShiftId = shCheck.value ?? null;
  }

  if (payload.selectedDurationOptionId !== undefined) {
    const doCheck = sanitizeOptionalStringId(payload.selectedDurationOptionId, 80);
    if (!doCheck.ok) return { ok: false, status: 400, action, id: targetId, error: 'Trường selectedDurationOptionId không hợp lệ.' };
    nextRecord.selectedDurationOptionId = doCheck.value ?? null;
  }

  if (payload.status !== undefined) {
    const sRaw = String(payload.status).trim();
    const mapped = LEGACY_STATUS_MAP[sRaw] || sRaw;
    if (!(VALID_APPOINTMENT_STATUSES as readonly string[]).includes(mapped)) {
      return { ok: false, status: 400, action, id: targetId, error: 'Trường status chỉ nhận: PENDING, IN_PROGRESS, COMPLETED, CONFLICT.' };
    }
    nextRecord.status = mapped;
  }

  if (payload.notes !== undefined) {
    if (payload.notes === null) {
      nextRecord.notes = null;
    } else if (typeof payload.notes === 'string') {
      nextRecord.notes = payload.notes.slice(0, 1000);
    } else {
      return { ok: false, status: 400, action, id: targetId, error: 'Trường notes phải là chuỗi văn bản.' };
    }
  }

  for (const boolField of ['allowSameAssistant', 'needsAssistant1', 'needsAssistant2', 'isPriority', 'isDeleted'] as const) {
    if (payload[boolField] !== undefined) {
      if (typeof payload[boolField] !== 'boolean') {
        return { ok: false, status: 400, action, id: targetId, error: `Trường ${boolField} phải là boolean.` };
      }
      nextRecord[boolField] = payload[boolField];
    }
  }

  for (const numField of ['mainBusyStart', 'mainBusyEnd', 'asst1BusyStart', 'asst1BusyEnd', 'asst2BusyStart', 'asst2BusyEnd', 'restMinutes'] as const) {
    const checked = sanitizeOptionalNumber(payload[numField]);
    if (!checked.ok) return { ok: false, status: 400, action, id: targetId, error: `Trường ${numField} không hợp lệ.` };
    if (checked.value !== undefined) nextRecord[numField] = checked.value;
  }

  nextRecord.updatedAt = nowIso;

  const { error } = await supabase.from('appointments').upsert({ id: targetId, data: nextRecord });
  if (error) {
    return { ok: false, status: 500, action, id: targetId, error: 'Không thể cập nhật thủ thuật vào cơ sở dữ liệu.' };
  }

  const maps = await getMaps();
  return {
    ok: true,
    status: 200,
    action,
    id: targetId,
    appointment: enrichAppointment(nextRecord, maps.patientMap, maps.staffMap, maps.procMap, maps.deptMap, nextRecord.deptId),
    raw: nextRecord,
  };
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
    hisOrderId: appt.hisOrderId || null,
    orderedByStaffName: appt.orderedByStaffName || null,
    unassignedKtv: !appt.staffId,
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
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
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
        error: 'API Key chỉ đọc đã được cố định vĩnh viễn thành 1 khóa duy nhất và không thể thay đổi hay thu hồi.',
      });
    }

    // ---------------------------------------------------------
    // 1b. Admin Scoped Write API Key Management Routes
    // ---------------------------------------------------------
    if (
      method === 'POST' &&
      (routePath === '/admin/write-keys/list' ||
        routePath === '/admin/write-keys/create' ||
        routePath === '/admin/write-keys/rotate' ||
        routePath === '/admin/write-keys/lock')
    ) {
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

        if (routePath === '/admin/write-keys/list') {
          const allMap = await listAllStoredWriteKeyConfigs();
          const scopes = ['admin', ...DEPARTMENTS.map(d => d.id)];
          const keys = scopes.map(s => serializeWriteKeyForAdmin(s, allMap.get(s) || null, true));
          return sendJson(res, 200, { ok: true, keys });
        }

        const scope = typeof body?.scope === 'string' ? body.scope.trim() : '';
        if (!isValidWriteScope(scope)) {
          return sendJson(res, 400, { ok: false, error: 'Phạm vi khoa/admin không hợp lệ.' });
        }

        const nowIso = new Date().toISOString();
        const actor = authResult.user.username;

        if (routePath === '/admin/write-keys/create') {
          const existing = await getStoredWriteKeyConfig(scope);
          if (existing) {
            return sendJson(res, 409, {
              ok: false,
              error: 'API chỉnh sửa cho phạm vi này đã được tạo và đang cố định. Hãy dùng nút Làm mới để đổi khóa hoặc Khóa API để tạm ngừng.',
            });
          }

          const rawKey = generateWriteApiKey(scope);
          const salt = crypto.randomBytes(16).toString('hex');
          const keyHash = hashApiKeyWithSalt(rawKey, salt);
          const configPayload: StoredScopedWriteKeyConfig = {
            id: getWriteKeyDocId(scope),
            scope,
            scopeType: scope === 'admin' ? 'admin' : 'department',
            deptId: scope === 'admin' ? null : scope,
            keyId: crypto.randomBytes(8).toString('hex'),
            keyPrefix: formatWriteKeyPrefix(rawKey),
            keyHash,
            salt,
            sealedKey: sealApiKey(rawKey),
            locked: false,
            version: 1,
            createdAt: nowIso,
            createdBy: actor,
            updatedAt: nowIso,
            updatedBy: actor,
            rotatedAt: null,
            rotatedBy: null,
            lockedAt: null,
            lockedBy: null,
          };

          const { error } = await supabase.from('templates').upsert({
            id: configPayload.id,
            data: configPayload,
          });
          if (error) {
            return sendJson(res, 500, { ok: false, error: 'Không thể lưu API chỉnh sửa mới lên cơ sở dữ liệu.' });
          }

          return sendJson(res, 201, {
            ok: true,
            key: serializeWriteKeyForAdmin(scope, configPayload, true),
          });
        }

        if (routePath === '/admin/write-keys/rotate') {
          const existing = await getStoredWriteKeyConfig(scope);
          if (!existing) {
            return sendJson(res, 404, { ok: false, error: 'Chưa có API chỉnh sửa cho phạm vi này để làm mới.' });
          }

          const rawKey = generateWriteApiKey(scope);
          const salt = crypto.randomBytes(16).toString('hex');
          const keyHash = hashApiKeyWithSalt(rawKey, salt);
          const updatedPayload: StoredScopedWriteKeyConfig = {
            ...existing,
            id: getWriteKeyDocId(scope),
            keyId: crypto.randomBytes(8).toString('hex'),
            keyPrefix: formatWriteKeyPrefix(rawKey),
            keyHash,
            salt,
            sealedKey: sealApiKey(rawKey),
            version: (existing.version || 1) + 1,
            updatedAt: nowIso,
            updatedBy: actor,
            rotatedAt: nowIso,
            rotatedBy: actor,
          };

          const { error } = await supabase.from('templates').upsert({
            id: updatedPayload.id,
            data: updatedPayload,
          });
          if (error) {
            return sendJson(res, 500, { ok: false, error: 'Không thể làm mới API chỉnh sửa trên cơ sở dữ liệu.' });
          }

          return sendJson(res, 200, {
            ok: true,
            key: serializeWriteKeyForAdmin(scope, updatedPayload, true),
          });
        }

        if (routePath === '/admin/write-keys/lock') {
          const existing = await getStoredWriteKeyConfig(scope);
          if (!existing) {
            return sendJson(res, 404, { ok: false, error: 'Chưa có API chỉnh sửa cho phạm vi này để khóa/mở khóa.' });
          }
          if (typeof body?.locked !== 'boolean') {
            return sendJson(res, 400, { ok: false, error: 'Thiếu trạng thái khóa hợp lệ (locked: true/false).' });
          }

          const updatedPayload: StoredScopedWriteKeyConfig = {
            ...existing,
            id: getWriteKeyDocId(scope),
            locked: body.locked,
            updatedAt: nowIso,
            updatedBy: actor,
            lockedAt: body.locked ? nowIso : null,
            lockedBy: body.locked ? actor : null,
          };

          const { error } = await supabase.from('templates').upsert({
            id: updatedPayload.id,
            data: updatedPayload,
          });
          if (error) {
            return sendJson(res, 500, { ok: false, error: 'Không thể cập nhật trạng thái khóa của API chỉnh sửa.' });
          }

          return sendJson(res, 200, {
            ok: true,
            key: serializeWriteKeyForAdmin(scope, updatedPayload, true),
          });
        }
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi quản lý API chỉnh sửa.' });
      }
    }

    // ---------------------------------------------------------
    // 2. Authenticated Read-Only & Scoped Read/Write Extension Endpoints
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
          apiVersion: '2.0.0',
          serverTime: new Date().toISOString(),
          todayVn: getTodayVnIso(),
          authScope: buildAuthScopePayload(auth),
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
          authScope: buildAuthScopePayload(auth),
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

        const requestedDeptId = sanitizeSafeIdentifier(searchParams.get('deptId'));
        const performingDeptId = sanitizeSafeIdentifier(searchParams.get('performingDeptId'));
        const patientId = sanitizeSafeIdentifier(searchParams.get('patientId'));
        const staffId = sanitizeSafeIdentifier(searchParams.get('staffId'));
        const procedureId = sanitizeSafeIdentifier(searchParams.get('procedureId'));
        if ([requestedDeptId, performingDeptId, patientId, staffId, procedureId].some(v => v === '')) {
          return sendJson(res, 400, { ok: false, error: 'Tham số định danh chứa ký tự không hợp lệ.' });
        }

        if (auth.deptId && requestedDeptId && requestedDeptId !== auth.deptId) {
          const allowedName = DEPARTMENTS.find(d => d.id === auth.deptId)?.name || auth.deptId;
          return sendJson(res, 403, {
            ok: false,
            error: `API này chỉ được phép truy cập dữ liệu của ${allowedName}.`,
          });
        }
        const deptId = auth.deptId || requestedDeptId;

        const patientCodeRaw = (searchParams.get('patientCode') || '').trim().slice(0, 64);
        const rawStatusInput = (searchParams.get('status') || '').trim();
        const statusRaw = rawStatusInput ? (LEGACY_STATUS_MAP[rawStatusInput] || rawStatusInput) : '';
        if (statusRaw && !(VALID_APPOINTMENT_STATUSES as readonly string[]).includes(statusRaw)) {
          return sendJson(res, 400, { ok: false, error: 'Tham số status chỉ nhận: PENDING, IN_PROGRESS, COMPLETED, CONFLICT.' });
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

        const requestedDeptId = sanitizeSafeIdentifier(searchParams.get('deptId'));
        if (requestedDeptId === '') {
          return sendJson(res, 400, { ok: false, error: 'Tham số deptId không hợp lệ.' });
        }
        if (auth.deptId && requestedDeptId && requestedDeptId !== auth.deptId) {
          const allowedName = DEPARTMENTS.find(d => d.id === auth.deptId)?.name || auth.deptId;
          return sendJson(res, 403, {
            ok: false,
            error: `API này chỉ được phép truy cập biến động của ${allowedName}.`,
          });
        }
        const deptId = auth.deptId || requestedDeptId;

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
        const requestedDeptId = sanitizeSafeIdentifier(searchParams.get('deptId'));
        if (requestedDeptId === '') {
          return sendJson(res, 400, { ok: false, error: 'Tham số deptId không hợp lệ.' });
        }
        if (auth.deptId && requestedDeptId && requestedDeptId !== auth.deptId) {
          const allowedName = DEPARTMENTS.find(d => d.id === auth.deptId)?.name || auth.deptId;
          return sendJson(res, 403, {
            ok: false,
            error: `API này chỉ được phép truy cập danh sách bệnh nhân của ${allowedName}.`,
          });
        }
        const deptId = auth.deptId || requestedDeptId;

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

    // ---------------------------------------------------------
    // 3. Two-Way Write / Edit Endpoints (Requires Write API Key)
    // ---------------------------------------------------------
    if (method === 'POST' && routePath === '/procedures') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      let body: Record<string, any>;
      try {
        body = await readJsonBody(req);
      } catch (err: any) {
        if (err?.message === 'PAYLOAD_TOO_LARGE') {
          return sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt quá kích thước cho phép.' });
        }
        return sendJson(res, 400, { ok: false, error: 'Dữ liệu JSON gửi lên không hợp lệ.' });
      }

      try {
        const result = await executeAppointmentWriteOp({
          action: 'create',
          id: typeof body?.id === 'string' ? body.id : undefined,
          payload: body,
          auth,
        });
        if (!result.ok) {
          return sendJson(res, result.status, { ok: false, error: result.error, current: result.current });
        }
        return sendJson(res, 201, {
          ok: true,
          authScope: buildAuthScopePayload(auth),
          appointment: result.appointment,
          raw: result.raw,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi tạo thủ thuật mới.' });
      }
    }

    if (method === 'POST' && routePath === '/procedures/sync') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });
      if (!auth.canWrite) {
        return sendJson(res, 403, {
          ok: false,
          error: 'API Key chỉ đọc không có quyền đồng bộ 2 chiều. Vui lòng sử dụng API chỉnh sửa.',
        });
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

      const operations = Array.isArray(body?.operations) ? body.operations : null;
      if (!operations || operations.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Thiếu danh sách operations để đồng bộ.' });
      }
      if (operations.length > 100) {
        return sendJson(res, 400, { ok: false, error: 'Mỗi lần đồng bộ hàng loạt chỉ cho phép tối đa 100 thủ thuật.' });
      }

      try {
        const { patients, staff, procedures } = await getLookupData();
        const lookups = {
          patientMap: new Map<string, any>(patients.map(p => [p.id, p])),
          staffMap: new Map<string, any>(staff.map(s => [s.id, s])),
          procMap: new Map<string, any>(procedures.map(p => [p.id, p])),
          deptMap: new Map<string, DepartmentItem>(DEPARTMENTS.map(d => [d.id, d])),
        };

        const results: any[] = [];
        let succeeded = 0;
        let failed = 0;
        let conflicts = 0;

        for (let i = 0; i < operations.length; i++) {
          const op = operations[i];
          const action = op?.action;
          if (!['create', 'update', 'delete', 'restore'].includes(action)) {
            failed++;
            results.push({ index: i, ok: false, status: 400, error: 'action chỉ nhận: create, update, delete, restore.' });
            continue;
          }

          const opResult = await executeAppointmentWriteOp({
            action,
            id: typeof op?.id === 'string' ? op.id : (typeof op?.appointmentId === 'string' ? op.appointmentId : undefined),
            payload: op?.data && typeof op.data === 'object' ? op.data : op,
            expectedUpdatedAt: typeof op?.expectedUpdatedAt === 'string' ? op.expectedUpdatedAt : undefined,
            auth,
            lookups,
          });

          if (opResult.ok) {
            succeeded++;
          } else if (opResult.status === 409) {
            conflicts++;
          } else {
            failed++;
          }

          results.push({
            index: i,
            action,
            id: opResult.id || op?.id || null,
            ok: opResult.ok,
            status: opResult.status,
            error: opResult.error || null,
            appointment: opResult.appointment || null,
            current: opResult.current || null,
          });
        }

        return sendJson(res, 200, {
          ok: true,
          serverTime: new Date().toISOString(),
          authScope: buildAuthScopePayload(auth),
          summary: {
            total: operations.length,
            succeeded,
            failed,
            conflicts,
          },
          results,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi đồng bộ hàng loạt thủ thuật.' });
      }
    }

    const restoreMatch = routePath.match(/^\/procedures\/([a-zA-Z0-9_.-]+)\/restore$/);
    if (method === 'POST' && restoreMatch) {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      try {
        const result = await executeAppointmentWriteOp({
          action: 'restore',
          id: restoreMatch[1],
          auth,
        });
        if (!result.ok) {
          return sendJson(res, result.status, { ok: false, error: result.error, current: result.current });
        }
        return sendJson(res, 200, {
          ok: true,
          authScope: buildAuthScopePayload(auth),
          appointment: result.appointment,
          raw: result.raw,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi khôi phục thủ thuật.' });
      }
    }

    const singleProcMatch = routePath.match(/^\/procedures\/([a-zA-Z0-9_.-]+)$/);
    if (singleProcMatch && singleProcMatch[1] !== 'changes' && singleProcMatch[1] !== 'sync') {
      const procApptId = singleProcMatch[1];

      if (method === 'PATCH' || method === 'PUT') {
        const auth = await authenticateExtensionApiKey(req);
        if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

        let body: Record<string, any>;
        try {
          body = await readJsonBody(req);
        } catch (err: any) {
          if (err?.message === 'PAYLOAD_TOO_LARGE') {
            return sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt quá kích thước cho phép.' });
          }
          return sendJson(res, 400, { ok: false, error: 'Dữ liệu JSON gửi lên không hợp lệ.' });
        }

        try {
          const result = await executeAppointmentWriteOp({
            action: 'update',
            id: procApptId,
            payload: body,
            expectedUpdatedAt: typeof body?.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : undefined,
            auth,
          });
          if (!result.ok) {
            return sendJson(res, result.status, { ok: false, error: result.error, current: result.current });
          }
          return sendJson(res, 200, {
            ok: true,
            authScope: buildAuthScopePayload(auth),
            appointment: result.appointment,
            raw: result.raw,
          });
        } catch {
          return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi cập nhật thủ thuật.' });
        }
      }

      if (method === 'DELETE') {
        const auth = await authenticateExtensionApiKey(req);
        if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

        try {
          const result = await executeAppointmentWriteOp({
            action: 'delete',
            id: procApptId,
            expectedUpdatedAt: (searchParams.get('expectedUpdatedAt') || '').trim() || undefined,
            auth,
          });
          if (!result.ok) {
            return sendJson(res, result.status, { ok: false, error: result.error, current: result.current });
          }
          return sendJson(res, 200, {
            ok: true,
            authScope: buildAuthScopePayload(auth),
            deletedId: result.id,
            isDeleted: true,
            appointment: result.appointment,
          });
        } catch {
          return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi xóa mềm thủ thuật.' });
        }
      }
    }

    // ---------------------------------------------------------
    // 4. Master 1-Button HIS Orders Sync (Auto-Referrals + Unassigned KTV Queue)
    // ---------------------------------------------------------
    if (method === 'POST' && routePath === '/orders/sync') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });
      if (!auth.canWrite) {
        return sendJson(res, 403, {
          ok: false,
          error: 'API Key chỉ đọc không có quyền đồng bộ chỉ định từ HIS. Vui lòng sử dụng API chỉnh sửa.',
        });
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

      const normalizeIncomingIsoDate = (raw: unknown): string => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (!s) return '';
        if (isValidIsoDate(s)) return s;
        const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
        if (dmy) {
          const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
          return isValidIsoDate(iso) ? iso : '';
        }
        const ymd = s.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
        if (ymd) {
          const iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
          return isValidIsoDate(iso) ? iso : '';
        }
        return '';
      };

      const normalizeIncomingHHmm = (raw: unknown): string => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (!s) return '';
        const match = s.match(/(\d{1,2}):(\d{2})/);
        if (!match) return '';
        const hhmm = `${match[1].padStart(2, '0')}:${match[2]}`;
        return isValidHHmm(hhmm) ? hhmm : '';
      };

      const minutesToHHmm = (totalMin: number): string => {
        const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
        const h = Math.floor(clamped / 60);
        const m = clamped % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      };

      const rawDeptId = sanitizeSafeIdentifier(
        body?.workingDeptId ?? body?.hisDeptId ?? body?.deptId ?? '',
        64
      );
      if (rawDeptId === '') {
        return sendJson(res, 400, { ok: false, error: 'Mã khoa làm việc (workingDeptId) chứa ký tự không hợp lệ.' });
      }
      const rawDeptName = typeof (body?.workingDeptName ?? body?.hisDeptName ?? body?.deptName) === 'string'
        ? String(body?.workingDeptName ?? body?.hisDeptName ?? body?.deptName).trim()
        : '';

      let workingDept: DepartmentItem | undefined;
      if (rawDeptId) {
        workingDept = DEPARTMENTS.find(d => d.id === rawDeptId);
      } else if (rawDeptName) {
        const normTarget = normalizeViText(rawDeptName).replace(/^khoa\s+/, '').trim();
        workingDept = DEPARTMENTS.find(d => {
          const normD = normalizeViText(d.name).replace(/^khoa\s+/, '').trim();
          return normD === normTarget || (normTarget && (normD.includes(normTarget) || normTarget.includes(normD)));
        });
      } else if (auth.deptId) {
        workingDept = DEPARTMENTS.find(d => d.id === auth.deptId);
      }

      if (!workingDept) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Không xác định được Khoa làm việc hợp lệ (cần gửi workingDeptId hoặc workingDeptName).',
        });
      }

      if (auth.deptId && workingDept.id !== auth.deptId) {
        const allowedName = DEPARTMENTS.find(d => d.id === auth.deptId)?.name || auth.deptId;
        return sendJson(res, 403, {
          ok: false,
          error: `API này chỉ được phép đồng bộ chỉ định từ ${allowedName}, không được phép dùng cho ${workingDept.name}.`,
        });
      }

      const workingDate = normalizeIncomingIsoDate(
        body?.workingDate ?? body?.hisWorkingDate ?? body?.activeDate ?? body?.date
      );
      if (!workingDate) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Thiếu hoặc sai định dạng ngày làm việc (workingDate: YYYY-MM-DD hoặc DD/MM/YYYY).',
        });
      }

      const orders = Array.isArray(body?.orders) ? body.orders : null;
      if (!orders || orders.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Thiếu danh sách chỉ định (orders) để đồng bộ.' });
      }
      if (orders.length > 200) {
        return sendJson(res, 400, { ok: false, error: 'Mỗi lần đồng bộ chỉ định tổng cho phép tối đa 200 dòng.' });
      }

      const updateExistingTime = body?.updateExistingTime !== false;
      const autoReferralDepts = new Set(['dept_xetnghiem', 'dept_cdha', 'dept_phcn']);

      try {
        const [{ patients, staff, procedures }, existingApptsInWindow] = await Promise.all([
          getLookupData(),
          fetchSupabaseTablePaged<any>('appointments', { date: workingDate }),
        ]);

        const deptMap = new Map<string, DepartmentItem>(DEPARTMENTS.map(d => [d.id, d]));
        const patientById = new Map<string, any>(patients.map(p => [p.id, p]));
        const staffById = new Map<string, any>(staff.map(s => [s.id, s]));
        const procById = new Map<string, any>(procedures.map(p => [p.id, p]));

        const matchPatient = (item: any): any | null => {
          const pid = sanitizeSafeIdentifier(item?.patientId, 80);
          if (pid && patientById.has(pid)) return patientById.get(pid);

          const pCode = typeof item?.patientCode === 'string' ? item.patientCode.trim().toLowerCase() : '';
          if (pCode) {
            const foundByCode = patients.find(
              p =>
                String(p?.code || '').trim().toLowerCase() === pCode &&
                (p.admittedByDeptId === workingDept!.id || !workingDept!.type || workingDept!.type === 'SUPPORT')
            ) || patients.find(p => String(p?.code || '').trim().toLowerCase() === pCode);
            if (foundByCode) return foundByCode;
          }

          const pNameNorm = normalizeViText(typeof item?.patientName === 'string' ? item.patientName : '');
          if (pNameNorm) {
            const yobDigits = String(item?.yob || '').replace(/\D/g, '').slice(0, 4);
            const candidates = patients.filter(p => {
              if (p.admittedByDeptId !== workingDept!.id) return false;
              if (normalizeViText(p.name) !== pNameNorm) return false;
              if (yobDigits && p.dob) {
                const py = String(p.dob).slice(0, 4);
                return py === yobDigits;
              }
              return true;
            });
            if (candidates.length === 1) return candidates[0];
          }
          return null;
        };

        const STANDARD_SUPPORT_CATALOG: Array<{
          id: string;
          name: string;
          deptId: 'dept_xetnghiem' | 'dept_cdha';
          durationMinutes: number;
          keywords: string[];
        }> = [
          // Xét nghiệm
          { id: 'pr_xn_nuoctieu', name: 'Nước tiểu', deptId: 'dept_xetnghiem', durationMinutes: 15, keywords: ['nuoc tieu'] },
          { id: 'pr_xn_sinhhoa', name: 'Sinh hóa', deptId: 'dept_xetnghiem', durationMinutes: 15, keywords: ['sinh hoa', 'hoa sinh'] },
          { id: 'pr_xn_huyethoc', name: 'Huyết học', deptId: 'dept_xetnghiem', durationMinutes: 15, keywords: ['huyet hoc', 'tong phan tich te bao mau'] },
          { id: 'pr_xn_dongmau', name: 'Đông máu', deptId: 'dept_xetnghiem', durationMinutes: 15, keywords: ['dong mau'] },
          { id: 'pr_xn_visinh', name: 'Vi sinh', deptId: 'dept_xetnghiem', durationMinutes: 20, keywords: ['vi sinh', 'nuoi cay'] },
          { id: 'pr_xn_miendich', name: 'Miễn dịch', deptId: 'dept_xetnghiem', durationMinutes: 20, keywords: ['mien dich'] },
          { id: 'pr5', name: 'Xét nghiệm máu', deptId: 'dept_xetnghiem', durationMinutes: 15, keywords: ['xet nghiem mau'] },
          // CĐHA
          { id: 'pr_cdha_xquang', name: 'X-quang', deptId: 'dept_cdha', durationMinutes: 15, keywords: ['x-quang', 'x quang', 'xquang', 'chup x'] },
          { id: 'pr_cdha_dientim', name: 'Điện tim', deptId: 'dept_cdha', durationMinutes: 15, keywords: ['dien tim', 'dien tam do', 'ecg'] },
          { id: 'pr_cdha_ct', name: 'Chụp CT', deptId: 'dept_cdha', durationMinutes: 20, keywords: ['ct scanner', 'cat lop vi tinh', 'chup ct'] },
          { id: 'pr_cdha_mri', name: 'Chụp MRI', deptId: 'dept_cdha', durationMinutes: 30, keywords: ['mri', 'cong huong tu'] },
          { id: 'pr_cdha_noisoi', name: 'Nội soi', deptId: 'dept_cdha', durationMinutes: 25, keywords: ['noi soi'] },
          { id: 'pr4', name: 'Siêu âm', deptId: 'dept_cdha', durationMinutes: 20, keywords: ['sieu am'] },
        ];

        const resolveHintedSupportDeptId = (item: any): 'dept_xetnghiem' | 'dept_cdha' | null => {
          const hint = sanitizeSafeIdentifier(
            item?.targetDeptId ?? item?.performDeptId ?? item?.deptId ?? '',
            64
          );
          if (hint === 'dept_xetnghiem' || hint === 'dept_cdha') return hint;
          return null;
        };

        const ensureCatalogProcedure = async (spec: {
          id: string;
          name: string;
          deptId: 'dept_xetnghiem' | 'dept_cdha';
          durationMinutes: number;
        }): Promise<any | null> => {
          const normSpecName = normalizeViText(spec.name);
          const already =
            procById.get(spec.id) ||
            procedures.find(p => p.deptId === spec.deptId && normalizeViText(p.name) === normSpecName);
          if (already) return already;

          const newProc: Record<string, any> = {
            id: spec.id,
            name: spec.name,
            category: 'Lâm sàng',
            durationMinutes: spec.durationMinutes,
            mainBusyStart: 0,
            mainBusyEnd: 0,
            deptId: spec.deptId,
            ...(spec.deptId === 'dept_xetnghiem' || spec.deptId === 'dept_cdha' ? { isIndependent: true } : {}),
          };
          const { error: procErr } = await supabase
            .from('procedures')
            .upsert({ id: spec.id, data: newProc });
          if (procErr) return null;

          procedures.push(newProc);
          procById.set(spec.id, newProc);
          return newProc;
        };

        const matchProcedure = async (item: any): Promise<any | null> => {
          const prId = sanitizeSafeIdentifier(item?.procedureId, 80);
          if (prId && procById.has(prId)) return procById.get(prId);

          const rawName = typeof item?.procedureName === 'string' ? item.procedureName.trim() : '';
          const normName = normalizeViText(rawName);
          if (!normName) return null;

          const hintedSupportDept = resolveHintedSupportDeptId(item);

          // 1. Exact match (prefer hinted support dept, then workingDept, then autoReferralDepts)
          const exactMatches = procedures.filter(p => normalizeViText(p.name) === normName);
          if (exactMatches.length === 1) return exactMatches[0];
          if (exactMatches.length > 1) {
            return (
              (hintedSupportDept ? exactMatches.find(p => p.deptId === hintedSupportDept) : undefined) ||
              exactMatches.find(p => p.deptId === workingDept!.id) ||
              exactMatches.find(p => autoReferralDepts.has(p.deptId)) ||
              exactMatches[0]
            );
          }

          // 2. Check standard XN / CĐHA catalog aliases (prevents e.g. "Siêu âm" matching PHCN's "Siêu âm điều trị")
          const matchedStd = STANDARD_SUPPORT_CATALOG.find(spec => {
            if (hintedSupportDept && spec.deptId !== hintedSupportDept) return false;
            return spec.keywords.some(kw => normName.includes(kw));
          });
          if (matchedStd) {
            // Avoid stealing PHCN's "Siêu âm điều trị" / "Siêu âm trị liệu"
            const isPhcnUltrasound =
              matchedStd.id === 'pr4' &&
              !hintedSupportDept &&
              (normName.includes('dieu tri') || normName.includes('tri lieu'));
            if (!isPhcnUltrasound) {
              const ensured = await ensureCatalogProcedure(matchedStd);
              if (ensured) return ensured;
            }
          }

          // 3. Safe partial match against existing catalog
          const partialMatches = procedures.filter(p => {
            if (hintedSupportDept && p.deptId !== hintedSupportDept) return false;
            const pn = normalizeViText(p.name);
            return pn.length >= 4 && (normName.includes(pn) || pn.includes(normName));
          });
          if (partialMatches.length === 1) return partialMatches[0];
          if (partialMatches.length > 1) {
            const sameDept = partialMatches.filter(p => p.deptId === (hintedSupportDept || workingDept!.id));
            if (sameDept.length === 1) return sameDept[0];
            // Pick longest matching catalog name for specificity
            partialMatches.sort((a, b) => normalizeViText(b.name).length - normalizeViText(a.name).length);
            if (normalizeViText(partialMatches[0].name).length > normalizeViText(partialMatches[1].name).length) {
              return partialMatches[0];
            }
          }

          // 4. If Extension explicitly targeted dept_xetnghiem or dept_cdha, auto-create clean catalog item
          if (hintedSupportDept && rawName.length >= 2) {
            const cleanName = rawName.slice(0, 120);
            const hash = crypto.createHash('sha1').update(`${hintedSupportDept}:${normName}`).digest('hex').slice(0, 10);
            const prefix = hintedSupportDept === 'dept_xetnghiem' ? 'pr_xn_' : 'pr_cdha_';
            return await ensureCatalogProcedure({
              id: `${prefix}${hash}`,
              name: cleanName,
              deptId: hintedSupportDept,
              durationMinutes: 15,
            });
          }

          return null;
        };

        const matchDoctorStaff = (item: any, targetDeptId: string): any | null => {
          const sid = sanitizeSafeIdentifier(item?.staffId, 80);
          if (sid && staffById.has(sid)) return staffById.get(sid);

          const rawDoctor = typeof (item?.doctorName ?? item?.mainStaffName) === 'string'
            ? String(item?.doctorName ?? item?.mainStaffName).trim()
            : '';
          if (!rawDoctor) return null;
          const normDoc = normalizeViText(rawDoctor).replace(/^(bs|bsc|bsci|bscki|bsckii|ths|ts|ds|ys|dd|ktv)\s+/i, '').trim();
          if (!normDoc) return null;

          const activeCandidates = staff.filter(s => !s.isResigned);
          const exact = activeCandidates.filter(s => {
            const sn = normalizeViText(s.name).replace(/^(bs|bsc|bsci|bscki|bsckii|ths|ts|ds|ys|dd|ktv)\s+/i, '').trim();
            return sn === normDoc;
          });
          if (exact.length === 1) return exact[0];
          if (exact.length > 1) {
            return exact.find(s => s.deptId === targetDeptId) || exact[0];
          }
          return null;
        };

        const resolveProcDurationMinutes = (proc: any): number => {
          const opts = Array.isArray(proc?.durationOptions) ? proc.durationOptions.filter((o: any) => !o?.isDeleted) : [];
          const defOpt = opts.find((o: any) => o?.isDefault) || opts[0];
          const dur = Number(defOpt?.durationMinutes ?? proc?.durationMinutes ?? 15);
          return Number.isFinite(dur) && dur > 0 && dur <= 480 ? Math.round(dur) : 15;
        };

        const isReferralMatchForDept = (ref: any, deptId: string): boolean => {
          const s = String(ref?.specialty || '').toLowerCase().trim();
          const dName = (deptMap.get(deptId)?.name || '').toLowerCase().trim();
          return (
            s === deptId.toLowerCase() ||
            (dName && (s === dName || dName.includes(s) || s.includes(dName))) ||
            (deptId === 'dept_phcn' && s.includes('phcn')) ||
            (deptId === 'dept_cdha' && s.includes('cdha')) ||
            (deptId === 'dept_xetnghiem' && s.includes('xetnghiem'))
          );
        };

        const apptsPool: any[] = existingApptsInWindow.filter(a => a && !a.isDeleted);
        const apptsByExtraDate = new Map<string, any[]>();
        apptsByExtraDate.set(workingDate, apptsPool);

        const getApptsForDate = async (dateIso: string): Promise<any[]> => {
          if (apptsByExtraDate.has(dateIso)) return apptsByExtraDate.get(dateIso)!;
          const fetched = (await fetchSupabaseTablePaged<any>('appointments', { date: dateIso })).filter(a => a && !a.isDeleted);
          apptsByExtraDate.set(dateIso, fetched);
          return fetched;
        };

        const modifiedPatients = new Map<string, any>();
        const deptStats = new Map<string, { deptId: string; deptName: string; created: number; updated: number; unchanged: number }>();
        const bumpDeptStat = (deptId: string, kind: 'created' | 'updated' | 'unchanged') => {
          if (!deptStats.has(deptId)) {
            deptStats.set(deptId, {
              deptId,
              deptName: deptMap.get(deptId)?.name || deptId,
              created: 0,
              updated: 0,
              unchanged: 0,
            });
          }
          deptStats.get(deptId)![kind]++;
        };

        const summary = {
          total: orders.length,
          created: 0,
          updated: 0,
          unchanged: 0,
          skipped: 0,
          referralsCreated: 0,
          referralsUpdated: 0,
        };
        const results: any[] = [];
        const nowIso = new Date().toISOString();

        for (let i = 0; i < orders.length; i++) {
          const item = orders[i] || {};
          const rawHisOrderId = sanitizeSafeIdentifier(item?.hisOrderId ?? item?.orderId ?? '', 80);
          const hisOrderId = rawHisOrderId && rawHisOrderId !== '' ? rawHisOrderId : null;

          const patient = matchPatient(item);
          if (!patient) {
            summary.skipped++;
            results.push({
              index: i,
              hisOrderId,
              status: 'skipped',
              reason: 'Không tìm thấy bệnh nhân khớp trên MedFlow (hãy đồng bộ danh sách bệnh nhân trước).',
            });
            continue;
          }

          // Strict department isolation: clinical write keys can only push orders for their own department's patients
          if (auth.deptId && patient.admittedByDeptId && patient.admittedByDeptId !== auth.deptId) {
            summary.skipped++;
            results.push({
              index: i,
              hisOrderId,
              patientId: patient.id,
              status: 'skipped',
              reason: 'Bệnh nhân không thuộc khoa được cấp quyền của khóa API này.',
            });
            continue;
          }

          const proc = await matchProcedure(item);
          if (!proc) {
            summary.skipped++;
            results.push({
              index: i,
              hisOrderId,
              patientId: patient.id,
              patientName: patient.name,
              status: 'skipped',
              reason: `Chưa khớp được thủ thuật "${String(item?.procedureName || item?.procedureId || '').trim()}" trong danh mục MedFlow.`,
            });
            continue;
          }

          const orderDate = normalizeIncomingIsoDate(item?.orderDate ?? item?.date) || workingDate;
          const orderTime = normalizeIncomingHHmm(item?.orderTime ?? item?.startTime);
          if (!orderTime) {
            summary.skipped++;
            results.push({
              index: i,
              hisOrderId,
              patientId: patient.id,
              procedureId: proc.id,
              status: 'skipped',
              reason: 'Thiếu hoặc sai định dạng giờ chỉ định (orderTime: HH:mm).',
            });
            continue;
          }

          const providedEndTime = normalizeIncomingHHmm(item?.endTime);
          const startMin = timeStringToMinutes(orderTime);
          const durationMin = resolveProcDurationMinutes(proc);
          const endTime = providedEndTime && timeStringToMinutes(providedEndTime) > startMin
            ? providedEndTime
            : minutesToHHmm(startMin + durationMin);

          const rawDoctorName = typeof (item?.doctorName ?? item?.mainStaffName) === 'string'
            ? String(item?.doctorName ?? item?.mainStaffName).trim().slice(0, 120)
            : '';

          const perfDeptId: string = proc.deptId || patient.admittedByDeptId || workingDept.id;
          const isAutoReferralSupport = autoReferralDepts.has(perfDeptId);
          const targetDeptId = isAutoReferralSupport
            ? perfDeptId
            : (patient.admittedByDeptId || workingDept.id);

          // Step A: Silent auto-creation / update of Patient.referrals for XN, CĐHA, PHCN
          let referralAction: 'none' | 'created' | 'updated' | 'existing' = 'none';
          if (isAutoReferralSupport) {
            const currentPat = modifiedPatients.get(patient.id) || { ...patient };
            const currentRefs: any[] = Array.isArray(currentPat.referrals) ? currentPat.referrals.map((r: any) => ({ ...r })) : [];
            const activeIdx = currentRefs.findIndex(
              r => isReferralMatchForDept(r, perfDeptId) && r.status !== 'FINISHED'
            );

            if (activeIdx === -1) {
              const newRef: Record<string, any> = {
                specialty: perfDeptId,
                timestamp: orderTime,
                fromDeptId: patient.admittedByDeptId || workingDept.id,
                referralDate: orderDate,
                status: 'ACTIVE',
                procedureIds: [proc.id],
              };
              currentRefs.push(newRef);
              currentPat.referrals = currentRefs;
              currentPat.updatedAt = nowIso;
              modifiedPatients.set(patient.id, currentPat);
              referralAction = 'created';
              summary.referralsCreated++;
            } else {
              const existingRef = currentRefs[activeIdx];
              const existingProcIds: string[] = Array.isArray(existingRef.procedureIds) ? [...existingRef.procedureIds] : [];
              let refChanged = false;
              if (!existingProcIds.includes(proc.id)) {
                existingProcIds.push(proc.id);
                existingRef.procedureIds = existingProcIds;
                refChanged = true;
              }
              if (
                existingRef.referralDate === orderDate &&
                (!existingRef.timestamp || timeStringToMinutes(orderTime) < timeStringToMinutes(existingRef.timestamp))
              ) {
                existingRef.timestamp = orderTime;
                refChanged = true;
              }
              if (refChanged) {
                currentRefs[activeIdx] = existingRef;
                currentPat.referrals = currentRefs;
                currentPat.updatedAt = nowIso;
                modifiedPatients.set(patient.id, currentPat);
                referralAction = 'updated';
                summary.referralsUpdated++;
              } else {
                referralAction = 'existing';
              }
            }
          }

          // Step B: Match existing appointment idempotently
          const dayAppts = await getApptsForDate(orderDate);
          let existingAppt: any | undefined;
          if (hisOrderId) {
            existingAppt = dayAppts.find(a => a.hisOrderId && a.hisOrderId === hisOrderId);
          }
          if (!existingAppt) {
            existingAppt = dayAppts.find(
              a =>
                a.patientId === patient.id &&
                a.procedureId === proc.id &&
                a.date === orderDate &&
                (!hisOrderId || !a.hisOrderId)
            );
          }

          const notesStr = typeof item?.notes === 'string' && item.notes.trim()
            ? item.notes.trim().slice(0, 1000)
            : null;

          if (existingAppt) {
            const timeChanged = existingAppt.startTime !== orderTime || (providedEndTime && existingAppt.endTime !== endTime);
            const metaChanged =
              (hisOrderId && !existingAppt.hisOrderId) ||
              (rawDoctorName && !existingAppt.orderedByStaffName);

            if ((updateExistingTime && timeChanged) || metaChanged) {
              const updatedRecord: Record<string, any> = {
                ...existingAppt,
                id: existingAppt.id,
                startTime: updateExistingTime && timeChanged ? orderTime : existingAppt.startTime,
                endTime: updateExistingTime && timeChanged ? endTime : existingAppt.endTime,
                updatedAt: nowIso,
              };
              if (hisOrderId && !updatedRecord.hisOrderId) updatedRecord.hisOrderId = hisOrderId;
              if (rawDoctorName && !updatedRecord.orderedByStaffName) updatedRecord.orderedByStaffName = rawDoctorName;
              if (notesStr && !updatedRecord.notes) updatedRecord.notes = notesStr;

              const { error } = await supabase.from('appointments').upsert({ id: existingAppt.id, data: updatedRecord });
              if (error) {
                summary.skipped++;
                results.push({ index: i, hisOrderId, status: 'skipped', reason: 'Lỗi ghi cơ sở dữ liệu khi cập nhật thủ thuật.' });
                continue;
              }
              const idxInPool = dayAppts.findIndex(a => a.id === existingAppt.id);
              if (idxInPool >= 0) dayAppts[idxInPool] = updatedRecord;
              summary.updated++;
              bumpDeptStat(updatedRecord.deptId || targetDeptId, 'updated');
              results.push({
                index: i,
                hisOrderId,
                status: 'updated',
                appointmentId: existingAppt.id,
                targetDeptId: updatedRecord.deptId || targetDeptId,
                targetDeptName: deptMap.get(updatedRecord.deptId || targetDeptId)?.name || targetDeptId,
                startTime: updatedRecord.startTime,
                endTime: updatedRecord.endTime,
                unassignedKtv: !updatedRecord.staffId,
                referralAction,
              });
            } else {
              summary.unchanged++;
              bumpDeptStat(existingAppt.deptId || targetDeptId, 'unchanged');
              results.push({
                index: i,
                hisOrderId,
                status: 'unchanged',
                appointmentId: existingAppt.id,
                targetDeptId: existingAppt.deptId || targetDeptId,
                targetDeptName: deptMap.get(existingAppt.deptId || targetDeptId)?.name || targetDeptId,
                unassignedKtv: !existingAppt.staffId,
                referralAction,
              });
            }
            continue;
          }

          // Step C: Create new appointment
          let assignedStaffId = '';
          let orderingDoctorLabel = rawDoctorName || null;
          if (!isAutoReferralSupport) {
            const matchedDoctor = matchDoctorStaff(item, targetDeptId);
            if (!matchedDoctor) {
              summary.skipped++;
              results.push({
                index: i,
                hisOrderId,
                patientId: patient.id,
                patientName: patient.name,
                procedureId: proc.id,
                procedureName: proc.name,
                status: 'skipped',
                reason: rawDoctorName
                  ? `Chưa tìm thấy bác sĩ "${rawDoctorName}" trong danh sách nhân sự MedFlow.`
                  : 'Thiếu thông tin bác sĩ chỉ định cho thủ thuật của khoa lâm sàng.',
              });
              continue;
            }
            assignedStaffId = matchedDoctor.id;
            orderingDoctorLabel = orderingDoctorLabel || matchedDoctor.name;
          }

          const newApptId = `appt_his_${crypto.randomBytes(6).toString('hex')}`;
          const newRecord: Record<string, any> = {
            id: newApptId,
            patientId: patient.id,
            staffId: assignedStaffId, // '' for XN/CĐHA/PHCN waiting queue ("Chờ phân KTV")
            assistant1Id: null,
            assistant2Id: null,
            procedureId: proc.id,
            deptId: targetDeptId,
            date: orderDate,
            startTime: orderTime,
            endTime,
            status: 'PENDING',
            notes: notesStr,
            assignedMachineId: null,
            machineShiftId: null,
            isDeleted: false,
            updatedAt: nowIso,
            hisOrderId,
            orderedByStaffName: orderingDoctorLabel,
          };

          const { error } = await supabase.from('appointments').upsert({ id: newApptId, data: newRecord });
          if (error) {
            summary.skipped++;
            results.push({ index: i, hisOrderId, status: 'skipped', reason: 'Lỗi ghi cơ sở dữ liệu khi tạo thủ thuật mới.' });
            continue;
          }
          dayAppts.push(newRecord);
          summary.created++;
          bumpDeptStat(targetDeptId, 'created');
          results.push({
            index: i,
            hisOrderId,
            status: 'created',
            appointmentId: newApptId,
            targetDeptId,
            targetDeptName: deptMap.get(targetDeptId)?.name || targetDeptId,
            patientName: patient.name,
            procedureName: proc.name,
            startTime: orderTime,
            endTime,
            unassignedKtv: !assignedStaffId,
            referralAction,
          });
        }

        // Persist silently auto-created / updated Patient.referrals
        if (modifiedPatients.size > 0) {
          const patientUpserts = Array.from(modifiedPatients.entries()).map(([id, data]) => ({ id, data }));
          const { error: patErr } = await supabase.from('patients').upsert(patientUpserts);
          if (patErr) {
            return sendJson(res, 500, {
              ok: false,
              error: 'Đã đồng bộ chỉ định nhưng gặp lỗi khi tự tạo ngầm phiếu gửi khám chuyên khoa.',
              summary,
              byDepartment: Array.from(deptStats.values()),
              results,
            });
          }
        }

        return sendJson(res, 200, {
          ok: true,
          serverTime: nowIso,
          authScope: buildAuthScopePayload(auth),
          workingDeptId: workingDept.id,
          workingDeptName: workingDept.name,
          workingDate,
          summary,
          byDepartment: Array.from(deptStats.values()),
          results,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi đồng bộ tổng chỉ định bác sĩ từ HIS.' });
      }
    }

    // -------------------------------------------------------------------------
    // GET /api/ext/doctor-exams?date=YYYY-MM-DD
    // Read-only list of synced doctor exam busy blocks & weekend markers
    // -------------------------------------------------------------------------
    if (method === 'GET' && routePath === '/doctor-exams') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      const urlObj = new URL(req.url || '/', 'http://localhost');
      const dateParam = (urlObj.searchParams.get('date') || '').trim();
      const deptParam = (urlObj.searchParams.get('deptId') || '').trim();

      if (dateParam && !isValidIsoDate(dateParam)) {
        return sendJson(res, 400, { ok: false, error: 'Tham số date phải đúng định dạng YYYY-MM-DD.' });
      }

      try {
        let allRows: any[] = [];
        let from = 0;
        const step = 1000;
        while (true) {
          let qb = supabase
            .from('templates')
            .select('id, data')
            .like('id', 'sys_docexam_%');
          if (dateParam) qb = qb.filter('data->>date', 'eq', dateParam);
          const { data, error } = await qb.range(from, from + step - 1);
          if (error) {
            return sendJson(res, 500, { ok: false, error: 'Không thể tải dữ liệu giờ khám bác sĩ từ cơ sở dữ liệu.' });
          }
          if (!data || data.length === 0) break;
          allRows = allRows.concat(data);
          if (data.length < step) break;
          from += step;
        }

        let exams = allRows
          .filter(r => r?.data && typeof r.data === 'object')
          .map(r => ({ ...r.data, id: r.id }));

        if (auth.deptId) {
          exams = exams.filter(e => e.deptId === auth.deptId);
        } else if (deptParam) {
          exams = exams.filter(e => e.deptId === deptParam);
        }

        exams.sort((a, b) => {
          const dCmp = String(a.date || '').localeCompare(String(b.date || ''));
          if (dCmp !== 0) return dCmp;
          return String(a.sourceTime || a.startTime || '').localeCompare(String(b.sourceTime || b.startTime || ''));
        });

        return sendJson(res, 200, {
          ok: true,
          date: dateParam || null,
          total: exams.length,
          exams,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi tải giờ khám bác sĩ.' });
      }
    }

    // -------------------------------------------------------------------------
    // POST /api/ext/doctor-exams/sync
    // Sync admission / daily / weekend (:01, :02) / discharge doctor exam blocks
    // Stored separately under templates id prefix "sys_docexam_" (zero schema change)
    // -------------------------------------------------------------------------
    if (method === 'POST' && routePath === '/doctor-exams/sync') {
      const auth = await authenticateExtensionApiKey(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });
      if (!auth.canWrite) {
        return sendJson(res, 403, {
          ok: false,
          error: 'API Key chỉ đọc không có quyền đồng bộ giờ khám bác sĩ. Vui lòng sử dụng API chỉnh sửa.',
        });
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

      const rawExams = Array.isArray(body?.exams) ? body.exams : null;
      if (!rawExams || rawExams.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Thiếu danh sách giờ khám (exams) để đồng bộ.' });
      }
      if (rawExams.length > 500) {
        return sendJson(res, 400, { ok: false, error: 'Mỗi lần đồng bộ giờ khám cho phép tối đa 500 phiếu.' });
      }

      const clampMinutes = (val: unknown, fallback: number): number => {
        const n = typeof val === 'number' ? val : Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(1, Math.min(30, Math.round(n)));
      };

      const admissionMinutes = clampMinutes(body?.admissionMinutes, 3);
      const dailyMinutes = clampMinutes(body?.dailyMinutes, 5);
      const dischargeMinutes = clampMinutes(body?.dischargeMinutes, 2);
      const headReviewMinutes = clampMinutes(body?.headReviewMinutes, 1);

      const normalizeExamIsoDate = (raw: unknown): string => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (!s) return '';
        if (isValidIsoDate(s)) return s;
        const dmy = s.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
        if (dmy) {
          const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
          return isValidIsoDate(iso) ? iso : '';
        }
        const ymd = s.match(/(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
        if (ymd) {
          const iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
          return isValidIsoDate(iso) ? iso : '';
        }
        return '';
      };

      const normalizeExamTimeFull = (raw: unknown): { hhmm: string; full: string; seconds: string } | null => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (!s) return null;
        const m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (!m) return null;
        const hh = m[1].padStart(2, '0');
        const mm = m[2];
        const ss = (m[3] || '00').padStart(2, '0');
        const hhmm = `${hh}:${mm}`;
        if (!isValidHHmm(hhmm)) return null;
        return { hhmm, full: `${hh}:${mm}:${ss}`, seconds: ss };
      };

      const shiftIsoDateToWeekend = (isoDate: string, targetDayOfWeek: 0 | 6): string => {
        const parts = isoDate.split('-').map(Number);
        if (parts.length !== 3) return isoDate;
        const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
        if (Number.isNaN(dt.getTime())) return isoDate;
        const currentDow = dt.getUTCDay(); // 0 = Sun, 6 = Sat
        const delta = targetDayOfWeek === 6
          ? (6 - currentDow + 7) % 7
          : (7 - currentDow) % 7;
        dt.setUTCDate(dt.getUTCDate() + delta);
        const y = dt.getUTCFullYear();
        const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const d = String(dt.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      };

      const minutesToHHmmLocal = (totalMin: number): string => {
        const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
        const h = Math.floor(clamped / 60);
        const m = clamped % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      };

      const extractVnDateTimeParts = (raw: unknown): { date: string; hhmm: string; minutes: number } | null => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (!s) return null;
        const naiveMatch = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})(?::\d{2})?$/);
        if (naiveMatch && isValidIsoDate(naiveMatch[1])) {
          const h = Number(naiveMatch[2]);
          const m = Number(naiveMatch[3]);
          if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
            return {
              date: naiveMatch[1],
              hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
              minutes: h * 60 + m,
            };
          }
        }
        if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/i.test(s)) {
          const d = new Date(s);
          if (!Number.isNaN(d.getTime())) {
            // Convert explicitly to Vietnam time (UTC+7) so Vercel UTC runtime matches VN hospital timestamps
            const vn = new Date(d.getTime() + 7 * 60 * 60 * 1000);
            const y = vn.getUTCFullYear();
            const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
            const da = String(vn.getUTCDate()).padStart(2, '0');
            const h = vn.getUTCHours();
            const m = vn.getUTCMinutes();
            return {
              date: `${y}-${mo}-${da}`,
              hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
              minutes: h * 60 + m,
            };
          }
        }
        const dateOnly = normalizeExamIsoDate(s);
        return dateOnly ? { date: dateOnly, hhmm: '', minutes: -1 } : null;
      };

      const extractIsoDateFromDateTime = (raw: unknown): string => {
        const parts = extractVnDateTimeParts(raw);
        if (parts?.date) return parts.date;
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (!s) return '';
        const ymdMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
        if (ymdMatch && isValidIsoDate(ymdMatch[1])) return ymdMatch[1];
        return normalizeExamIsoDate(s);
      };

      const rawDeptId = sanitizeSafeIdentifier(
        body?.workingDeptId ?? body?.hisDeptId ?? body?.deptId ?? '',
        64
      );
      const rawDeptName = typeof (body?.workingDeptName ?? body?.hisDeptName ?? body?.deptName) === 'string'
        ? String(body?.workingDeptName ?? body?.hisDeptName ?? body?.deptName).trim()
        : '';

      let workingDept: DepartmentItem | undefined;
      if (rawDeptId) {
        workingDept = DEPARTMENTS.find(d => d.id === rawDeptId);
      } else if (rawDeptName) {
        const normTarget = normalizeViText(rawDeptName).replace(/^khoa\s+/, '').trim();
        workingDept = DEPARTMENTS.find(d => {
          const normD = normalizeViText(d.name).replace(/^khoa\s+/, '').trim();
          return normD === normTarget || (normTarget && (normD.includes(normTarget) || normTarget.includes(normD)));
        });
      } else if (auth.deptId) {
        workingDept = DEPARTMENTS.find(d => d.id === auth.deptId);
      }

      if (workingDept && auth.deptId && workingDept.id !== auth.deptId) {
        const allowedName = DEPARTMENTS.find(d => d.id === auth.deptId)?.name || auth.deptId;
        return sendJson(res, 403, {
          ok: false,
          error: `API này chỉ được phép đồng bộ giờ khám của ${allowedName}, không được phép thao tác trên ${workingDept.name}.`,
        });
      }

      try {
        const { patients, staff } = await getLookupData();
        const patientById = new Map<string, any>(patients.map(p => [p.id, p]));
        const staffById = new Map<string, any>(staff.map(s => [s.id, s]));

        const matchPatient = (item: any): any | null => {
          const pid = sanitizeSafeIdentifier(item?.patientId, 80);
          if (pid && patientById.has(pid)) return patientById.get(pid);

          const pCode = typeof item?.patientCode === 'string' ? item.patientCode.trim().toLowerCase() : '';
          if (pCode) {
            const byCode =
              (workingDept
                ? patients.find(p => String(p?.code || '').trim().toLowerCase() === pCode && p.admittedByDeptId === workingDept!.id)
                : undefined) ||
              patients.find(p => String(p?.code || '').trim().toLowerCase() === pCode);
            if (byCode) return byCode;
          }

          const pNameNorm = normalizeViText(typeof item?.patientName === 'string' ? item.patientName : '');
          if (pNameNorm) {
            const yobDigits = String(item?.yob || '').replace(/\D/g, '').slice(0, 4);
            const candidates = patients.filter(p => {
              if (workingDept && p.admittedByDeptId !== workingDept!.id) return false;
              if (normalizeViText(p.name) !== pNameNorm) return false;
              if (yobDigits && p.dob) return String(p.dob).slice(0, 4) === yobDigits;
              return true;
            });
            if (candidates.length === 1) return candidates[0];
          }
          return null;
        };

        const matchDoctor = (item: any, targetDeptId: string): any | null => {
          const sid = sanitizeSafeIdentifier(item?.staffId, 80);
          if (sid && staffById.has(sid)) return staffById.get(sid);

          const rawDoctor = typeof (item?.doctorName ?? item?.createdBy ?? item?.staffName) === 'string'
            ? String(item?.doctorName ?? item?.createdBy ?? item?.staffName).trim()
            : '';
          if (!rawDoctor) return null;
          const normDoc = normalizeViText(rawDoctor)
            .replace(/^(bs|bsc|bsci|bscki|bsckii|ths|ts|ds|ys|dd|ktv)\s+/i, '')
            .trim();
          if (!normDoc) return null;

          const activeCandidates = staff.filter(s => !s.isResigned);
          const exact = activeCandidates.filter(s => {
            const sn = normalizeViText(s.name)
              .replace(/^(bs|bsc|bsci|bscki|bsckii|ths|ts|ds|ys|dd|ktv)\s+/i, '')
              .trim();
            return sn === normDoc;
          });
          if (exact.length === 1) return exact[0];
          if (exact.length > 1) {
            return exact.find(s => s.deptId === targetDeptId) || exact[0];
          }
          return null;
        };

        const isDischargeText = (text: string): boolean => {
          if (!text) return false;
          const norm = normalizeViText(text);
          return (
            norm.includes('cho ra vien') ||
            norm.includes('giai quyet cho benh nhan ra vien') ||
            norm.includes('giai quyet ra vien') ||
            norm.includes('cho benh nhan ra vien') ||
            norm.includes('cho bn ra vien') ||
            norm.includes('xu tri ra vien') ||
            norm.includes('kham ra vien') ||
            norm.includes('xuat vien')
          );
        };

        // Pass 1: parse valid records so we can auto-detect each patient's earliest admission record
        interface ParsedExamCandidate {
          index: number;
          item: any;
          patient: any;
          doctor: any;
          deptId: string;
          hisRecordId: string | null;
          sourceDate: string;
          timeInfo: { hhmm: string; full: string; seconds: string };
          note: string | null;
        }

        const parsed: ParsedExamCandidate[] = [];
        const results: any[] = [];
        const summary = {
          total: rawExams.length,
          created: 0,
          updated: 0,
          unchanged: 0,
          skipped: 0,
          byKind: {
            ADMISSION: 0,
            DAILY: 0,
            HEAD_REVIEW: 0,
            DISCHARGE: 0,
            WEEKEND_SAT: 0,
            WEEKEND_SUN: 0,
          } as Record<string, number>,
        };

        for (let i = 0; i < rawExams.length; i++) {
          const item = rawExams[i] || {};
          const rawRecId = sanitizeSafeIdentifier(item?.hisRecordId ?? item?.recordId ?? item?.soPhieu ?? '', 80);
          const hisRecordId = rawRecId && rawRecId !== '' ? rawRecId : null;

          const patient = matchPatient(item);
          if (!patient) {
            summary.skipped++;
            results.push({
              index: i,
              hisRecordId,
              status: 'skipped',
              reason: 'Không tìm thấy bệnh nhân khớp trên MedFlow (hãy đồng bộ danh sách bệnh nhân trước).',
            });
            continue;
          }

          const targetDeptId: string = patient.admittedByDeptId || workingDept?.id || '';
          if (!targetDeptId) {
            summary.skipped++;
            results.push({
              index: i,
              hisRecordId,
              patientId: patient.id,
              status: 'skipped',
              reason: 'Không xác định được khoa của bệnh nhân.',
            });
            continue;
          }

          if (auth.deptId && targetDeptId !== auth.deptId) {
            summary.skipped++;
            results.push({
              index: i,
              hisRecordId,
              patientId: patient.id,
              status: 'skipped',
              reason: 'Bệnh nhân không thuộc khoa được cấp quyền của khóa API này.',
            });
            continue;
          }

          const doctor = matchDoctor(item, targetDeptId);
          if (!doctor) {
            const rawDocLabel = String(item?.doctorName ?? item?.createdBy ?? item?.staffName ?? '').trim();
            summary.skipped++;
            results.push({
              index: i,
              hisRecordId,
              patientId: patient.id,
              patientName: patient.name,
              status: 'skipped',
              reason: rawDocLabel
                ? `Chưa tìm thấy bác sĩ "${rawDocLabel}" trong danh sách nhân sự MedFlow.`
                : 'Thiếu thông tin bác sĩ tạo phiếu điều trị.',
            });
            continue;
          }

          const combined = typeof (item?.recordDateTime ?? item?.dateTime) === 'string'
            ? String(item?.recordDateTime ?? item?.dateTime).trim()
            : '';
          const sourceDate =
            normalizeExamIsoDate(item?.sourceDate ?? item?.recordDate ?? item?.date) ||
            normalizeExamIsoDate(combined);
          const timeInfo =
            normalizeExamTimeFull(item?.sourceTime ?? item?.recordTime ?? item?.time) ||
            normalizeExamTimeFull(combined);

          if (!sourceDate || !timeInfo) {
            summary.skipped++;
            results.push({
              index: i,
              hisRecordId,
              patientId: patient.id,
              patientName: patient.name,
              status: 'skipped',
              reason: 'Thiếu hoặc sai định dạng ngày/giờ khám (cần YYYY-MM-DD hoặc DD/MM/YYYY và HH:mm:ss).',
            });
            continue;
          }

          const rawNote = typeof (item?.note ?? item?.orderText ?? item?.yLenh) === 'string'
            ? String(item?.note ?? item?.orderText ?? item?.yLenh).trim().slice(0, 500)
            : '';

          parsed.push({
            index: i,
            item,
            patient,
            doctor,
            deptId: targetDeptId,
            hisRecordId,
            sourceDate,
            timeInfo,
            note: rawNote || null,
          });
        }

        // Track earliest non-weekend record per patient matching admission date
        // and earliest non-weekend record per patient+date to detect HEAD_REVIEW follow-ups
        const earliestByPatient = new Map<string, ParsedExamCandidate>();
        const earliestByPatientDate = new Map<string, ParsedExamCandidate>();
        for (const p of parsed) {
          if (p.timeInfo.seconds === '01' || p.timeInfo.seconds === '02') continue;
          const prev = earliestByPatient.get(p.patient.id);
          const key = `${p.sourceDate} ${p.timeInfo.full}`;
          if (!prev || key < `${prev.sourceDate} ${prev.timeInfo.full}`) {
            earliestByPatient.set(p.patient.id, p);
          }

          const dayKey = `${p.patient.id}|${p.sourceDate}`;
          const prevDay = earliestByPatientDate.get(dayKey);
          if (!prevDay || p.timeInfo.full < prevDay.timeInfo.full) {
            earliestByPatientDate.set(dayKey, p);
          }
        }

        const isBlankOrDotNote = (n: string | null): boolean => {
          if (!n) return true;
          const stripped = n.replace(/^\*?\s*y\s*l[eệ]nh\s*kh[aá]c\s*:?/i, '').trim();
          return !stripped || /^[\.\-\s,;]+$/.test(stripped);
        };

        // Build normalized DoctorExamBlock records
        const nowIso = new Date().toISOString();
        const candidates: Array<{ cand: ParsedExamCandidate; record: Record<string, any> }> = [];
        const dedupIds = new Set<string>();

        for (const cand of parsed) {
          const { item, patient, doctor, deptId, hisRecordId, sourceDate, timeInfo, note } = cand;
          const explicitKind = typeof item?.examKind === 'string' ? item.examKind.trim().toUpperCase() : '';
          const admIsoDate = extractIsoDateFromDateTime(patient?.admissionDate);
          const disIsoDate = extractIsoDateFromDateTime(patient?.dischargeDate);

          let examKind: 'ADMISSION' | 'DAILY' | 'HEAD_REVIEW' | 'DISCHARGE' | 'WEEKEND_SAT' | 'WEEKEND_SUN' = 'DAILY';
          let displayDate = sourceDate;
          let isBusyBlocking = true;
          let durationMinutes = dailyMinutes;

          const dayEarliest = earliestByPatientDate.get(`${patient.id}|${sourceDate}`);
          const isLaterSameDay = Boolean(dayEarliest && dayEarliest !== cand && timeInfo.full > dayEarliest.timeInfo.full);

          if (timeInfo.seconds === '01' || explicitKind === 'WEEKEND_SAT') {
            examKind = 'WEEKEND_SAT';
            displayDate = shiftIsoDateToWeekend(sourceDate, 6);
            isBusyBlocking = false;
            durationMinutes = dailyMinutes;
          } else if (timeInfo.seconds === '02' || explicitKind === 'WEEKEND_SUN') {
            examKind = 'WEEKEND_SUN';
            displayDate = shiftIsoDateToWeekend(sourceDate, 0);
            isBusyBlocking = false;
            durationMinutes = dailyMinutes;
          } else if (
            item?.isAdmission === true ||
            explicitKind === 'ADMISSION' ||
            (
              item?.isAdmission !== false &&
              admIsoDate &&
              sourceDate === admIsoDate &&
              earliestByPatient.get(patient.id) === cand
            )
          ) {
            examKind = 'ADMISSION';
            isBusyBlocking = true;
            durationMinutes = admissionMinutes;
          } else if (
            item?.isDischarge === true ||
            explicitKind === 'DISCHARGE' ||
            (item?.isDischarge !== false && note && isDischargeText(note)) ||
            (
              item?.isDischarge !== false &&
              (() => {
                const disVn = extractVnDateTimeParts(patient?.dischargeDate);
                if (!disVn || disVn.minutes < 0 || sourceDate !== disVn.date) return false;
                return Math.abs(disVn.minutes - timeStringToMinutes(timeInfo.hhmm)) <= 20;
              })()
            )
          ) {
            examKind = 'DISCHARGE';
            isBusyBlocking = true;
            durationMinutes = dischargeMinutes;
          } else if (
            item?.isHeadReview === true ||
            explicitKind === 'HEAD_REVIEW' ||
            (
              item?.isHeadReview !== false &&
              isLaterSameDay &&
              (
                dayEarliest!.doctor.id !== doctor.id ||
                isBlankOrDotNote(note)
              )
            )
          ) {
            examKind = 'HEAD_REVIEW';
            isBusyBlocking = true;
            durationMinutes = headReviewMinutes;
          } else {
            examKind = 'DAILY';
            isBusyBlocking = true;
            durationMinutes = dailyMinutes;
          }

          const startMin = timeStringToMinutes(timeInfo.hhmm);
          const endTime = minutesToHHmmLocal(startMin + durationMinutes);

          const hashSource = hisRecordId
            ? `${patient.id}:${hisRecordId}`
            : `${patient.id}:${sourceDate}:${timeInfo.full}:${doctor.id}`;
          const recordId = `sys_docexam_${crypto.createHash('sha1').update(hashSource).digest('hex').slice(0, 16)}`;
          if (dedupIds.has(recordId)) continue;
          dedupIds.add(recordId);

          const record: Record<string, any> = {
            id: recordId,
            hisRecordId,
            patientId: patient.id,
            patientName: patient.name,
            deptId,
            staffId: doctor.id,
            staffName: doctor.name,
            examKind,
            date: displayDate,
            sourceDate,
            sourceTime: timeInfo.full,
            startTime: timeInfo.hhmm,
            endTime,
            durationMinutes,
            isBusyBlocking,
            note,
            updatedAt: nowIso,
          };

          candidates.push({ cand, record });
        }

        // Load existing rows by ID in chunks of 100
        const existingMap = new Map<string, any>();
        const allIds = candidates.map(c => c.record.id);
        for (let i = 0; i < allIds.length; i += 100) {
          const chunk = allIds.slice(i, i + 100);
          const { data: existingRows, error: exErr } = await supabase
            .from('templates')
            .select('id, data')
            .in('id', chunk);
          if (exErr) {
            return sendJson(res, 500, { ok: false, error: 'Không thể kiểm tra dữ liệu giờ khám hiện có trên cơ sở dữ liệu.' });
          }
          if (Array.isArray(existingRows)) {
            existingRows.forEach(r => {
              if (r?.id && r?.data && typeof r.data === 'object') {
                existingMap.set(r.id, r.data);
              }
            });
          }
        }

        const upserts: Array<{ id: string; data: any }> = [];
        for (const { cand, record } of candidates) {
          const existing = existingMap.get(record.id);
          summary.byKind[record.examKind] = (summary.byKind[record.examKind] || 0) + 1;

          if (!existing) {
            upserts.push({ id: record.id, data: record });
            summary.created++;
            results.push({
              index: cand.index,
              id: record.id,
              hisRecordId: record.hisRecordId,
              status: 'created',
              examKind: record.examKind,
              isBusyBlocking: record.isBusyBlocking,
              date: record.date,
              sourceDate: record.sourceDate,
              sourceTime: record.sourceTime,
              startTime: record.startTime,
              endTime: record.endTime,
              staffName: record.staffName,
              patientName: record.patientName,
            });
            continue;
          }

          const changed =
            existing.staffId !== record.staffId ||
            existing.examKind !== record.examKind ||
            existing.date !== record.date ||
            existing.sourceDate !== record.sourceDate ||
            existing.sourceTime !== record.sourceTime ||
            existing.startTime !== record.startTime ||
            existing.endTime !== record.endTime ||
            existing.durationMinutes !== record.durationMinutes ||
            Boolean(existing.isBusyBlocking) !== Boolean(record.isBusyBlocking) ||
            (existing.note || null) !== (record.note || null);

          if (!changed) {
            summary.unchanged++;
            results.push({
              index: cand.index,
              id: record.id,
              hisRecordId: record.hisRecordId,
              status: 'unchanged',
              examKind: record.examKind,
              date: record.date,
              startTime: record.startTime,
              endTime: record.endTime,
            });
            continue;
          }

          upserts.push({ id: record.id, data: record });
          summary.updated++;
          results.push({
            index: cand.index,
            id: record.id,
            hisRecordId: record.hisRecordId,
            status: 'updated',
            examKind: record.examKind,
            isBusyBlocking: record.isBusyBlocking,
            date: record.date,
            sourceDate: record.sourceDate,
            sourceTime: record.sourceTime,
            startTime: record.startTime,
            endTime: record.endTime,
            staffName: record.staffName,
            patientName: record.patientName,
          });
        }

        // Batch upsert in chunks of 100
        for (let i = 0; i < upserts.length; i += 100) {
          const chunk = upserts.slice(i, i + 100);
          const { error: upErr } = await supabase.from('templates').upsert(chunk);
          if (upErr) {
            return sendJson(res, 500, { ok: false, error: 'Lỗi ghi dữ liệu giờ khám bác sĩ vào cơ sở dữ liệu.' });
          }
        }

        return sendJson(res, 200, {
          ok: true,
          serverTime: nowIso,
          authScope: buildAuthScopePayload(auth),
          durations: { admissionMinutes, dailyMinutes, dischargeMinutes, headReviewMinutes },
          summary,
          results,
        });
      } catch {
        return sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ khi đồng bộ giờ khám bác sĩ từ HIS.' });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'Endpoint API Extension không tồn tại.' });
  } catch {
    return sendJson(res, 500, { ok: false, error: 'Lỗi xử lý nội bộ trên máy chủ API.' });
  }
}
