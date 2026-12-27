import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { UserAccount, UserRole } from '../types';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Webhook,
  X,
} from 'lucide-react';

interface ExtensionApiModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccount;
  activeDate?: string;
  currentDeptId?: string;
}

interface FixedKeyMetadata {
  mode: 'env' | 'fixed';
  keyPrefix: string | null;
  createdAt: string | null;
  createdBy: string | null;
}

interface WriteKeyItem {
  scope: string;
  scopeType: 'admin' | 'department';
  deptId: string | null;
  label: string;
  deptType: 'CLINICAL' | 'SUPPORT' | null;
  exists: boolean;
  locked: boolean;
  version: number;
  keyPrefix: string | null;
  apiKey: string | null;
  createdAt: string | null;
  createdBy: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  rotatedAt: string | null;
  rotatedBy: string | null;
  lockedAt: string | null;
  lockedBy: string | null;
}

function sha256HexFallback(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = H[0], b = H[1], c = H[2], d = H[3];
    let e = H[4], f = H[5], g = H[6], h = H[7];

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map(val => val.toString(16).padStart(8, '0'))
    .join('');
}

async function computeAdminSessionDigest(username: string, password: string): Promise<string> {
  const normalized = `${username.trim().toLowerCase()}:${password.trim()}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle?.digest) {
    try {
      const encoded = new TextEncoder().encode(normalized);
      const digestBuffer = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digestBuffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return sha256HexFallback(normalized);
    }
  }
  return sha256HexFallback(normalized);
}

function maskKey(raw: string | null, revealed: boolean, visiblePrefixLen = 14): string {
  if (!raw) return '';
  if (revealed) return raw;
  const prefix = raw.slice(0, visiblePrefixLen);
  return `${prefix}${'•'.repeat(24)}`;
}

function formatViDateTime(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('vi-VN');
}

export const ExtensionApiModal: React.FC<ExtensionApiModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeDate,
  currentDeptId,
}) => {
  const [activeSection, setActiveSection] = useState<'write' | 'readonly' | 'docs'>('write');

  // Fixed read-only key state
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [fixedApiKey, setFixedApiKey] = useState<string | null>(null);
  const [keyMeta, setKeyMeta] = useState<FixedKeyMetadata | null>(null);
  const [revealKey, setRevealKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Scoped write keys state
  const [writeKeysLoading, setWriteKeysLoading] = useState(false);
  const [writeKeysError, setWriteKeysError] = useState<string | null>(null);
  const [writeKeysNotice, setWriteKeysNotice] = useState<string | null>(null);
  const [writeKeys, setWriteKeys] = useState<WriteKeyItem[]>([]);
  const [busyScope, setBusyScope] = useState<string | null>(null);
  const [revealedScopes, setRevealedScopes] = useState<Record<string, boolean>>({});
  const [copiedScope, setCopiedScope] = useState<string | null>(null);
  const [confirmRotateScope, setConfirmRotateScope] = useState<string | null>(null);
  const [scopeTestState, setScopeTestState] = useState<
    Record<string, { loading: boolean; ok?: boolean; message?: string }>
  >({});

  // Live API tester & docs state
  const [testApiKey, setTestApiKey] = useState('');
  const [testDate, setTestDate] = useState(activeDate || '');
  const [testDeptOverride, setTestDeptOverride] = useState(currentDeptId || '');
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    health: any;
    sampleProcedures: any;
  } | null>(null);

  const [activeDocTab, setActiveDocTab] = useState<'tester' | 'endpoints' | 'extension'>('tester');
  const [copiedSnippet, setCopiedSnippet] = useState<'manifest' | 'background' | 'curl_read' | 'curl_write' | 'curl_orders_sync' | 'curl_doctor_exams_sync' | null>(null);

  const isAdmin = currentUser?.role === UserRole.ADMIN;
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-medflow-url';
  const apiBaseUrl = `${originUrl}/api/ext`;

  const readJsonSafely = async (res: Response): Promise<any | null> => {
    const rawText = await res.text();
    if (!rawText) return null;
    try {
      return JSON.parse(rawText);
    } catch {
      return null;
    }
  };

  const formatApiFailure = (res: Response, data: any, fallback: string): string => {
    if (data?.error) return data.error;
    if (res.status === 404) {
      return 'Máy chủ API (/api/ext) chưa phản hồi (HTTP 404). Vui lòng deploy lại ứng dụng trên Vercel.';
    }
    if (res.status >= 500) {
      return `Lỗi máy chủ API (HTTP ${res.status}).`;
    }
    return fallback;
  };

  const getAdminAuthPayload = useCallback(async () => {
    const username = currentUser?.username?.trim() || '';
    const password = currentUser?.password?.trim() || '';
    if (!username || !password) {
      throw new Error('Phiên đăng nhập quản trị viên thiếu thông tin xác thực. Vui lòng đăng xuất và đăng nhập lại.');
    }
    const authDigest = await computeAdminSessionDigest(username, password);
    return { username, authDigest };
  }, [currentUser?.username, currentUser?.password]);

  const loadFixedApiKey = useCallback(async () => {
    if (!isAdmin) return;
    setKeyLoading(true);
    setKeyError(null);
    try {
      const auth = await getAdminAuthPayload();
      const res = await fetch('/api/ext/admin/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(auth),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !data?.apiKey) {
        setKeyError(formatApiFailure(res, data, 'Không thể tải API Key cố định từ máy chủ.'));
      } else {
        setFixedApiKey(data.apiKey);
        setTestApiKey(prev => prev || data.apiKey);
        setKeyMeta({
          mode: data.mode === 'env' ? 'env' : 'fixed',
          keyPrefix: data.keyPrefix || null,
          createdAt: data.createdAt || null,
          createdBy: data.createdBy || null,
        });
      }
    } catch (err: any) {
      setKeyError(err?.message || 'Không thể kết nối máy chủ API.');
    } finally {
      setKeyLoading(false);
    }
  }, [isAdmin, getAdminAuthPayload]);

  const loadWriteKeys = useCallback(async () => {
    if (!isAdmin) return;
    setWriteKeysLoading(true);
    setWriteKeysError(null);
    try {
      const auth = await getAdminAuthPayload();
      const res = await fetch('/api/ext/admin/write-keys/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(auth),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !Array.isArray(data?.keys)) {
        setWriteKeysError(formatApiFailure(res, data, 'Không thể tải danh sách API chỉnh sửa từ máy chủ.'));
      } else {
        setWriteKeys(data.keys as WriteKeyItem[]);
      }
    } catch (err: any) {
      setWriteKeysError(err?.message || 'Không thể kết nối máy chủ API.');
    } finally {
      setWriteKeysLoading(false);
    }
  }, [isAdmin, getAdminAuthPayload]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveSection('write');
    setRevealKey(false);
    setCopiedKey(false);
    setCopiedUrl(false);
    setRevealedScopes({});
    setCopiedScope(null);
    setConfirmRotateScope(null);
    setScopeTestState({});
    setWriteKeysNotice(null);
    setTestDate(activeDate || '');
    setTestDeptOverride(currentDeptId || '');
    setTestError(null);
    setTestResult(null);
    if (isAdmin) {
      void loadWriteKeys();
      void loadFixedApiKey();
    }
  }, [isOpen, isAdmin, activeDate, currentDeptId, loadWriteKeys, loadFixedApiKey]);

  const upsertWriteKeyItem = (updated: WriteKeyItem) => {
    setWriteKeys(prev => {
      const idx = prev.findIndex(item => item.scope === updated.scope);
      if (idx === -1) return [...prev, updated];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  };

  const handleCreateWriteKey = async (scope: string) => {
    setBusyScope(scope);
    setWriteKeysError(null);
    setWriteKeysNotice(null);
    try {
      const auth = await getAdminAuthPayload();
      const res = await fetch('/api/ext/admin/write-keys/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...auth, scope }),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !data?.key) {
        setWriteKeysError(formatApiFailure(res, data, 'Không thể tạo API chỉnh sửa.'));
      } else {
        upsertWriteKeyItem(data.key as WriteKeyItem);
        setRevealedScopes(prev => ({ ...prev, [scope]: true }));
        setWriteKeysNotice(`Đã tạo API chỉnh sửa cố định cho ${data.key.label}.`);
      }
    } catch (err: any) {
      setWriteKeysError(err?.message || 'Lỗi kết nối khi tạo API chỉnh sửa.');
    } finally {
      setBusyScope(null);
    }
  };

  const handleRotateWriteKey = async (scope: string) => {
    setBusyScope(scope);
    setWriteKeysError(null);
    setWriteKeysNotice(null);
    setConfirmRotateScope(null);
    try {
      const auth = await getAdminAuthPayload();
      const res = await fetch('/api/ext/admin/write-keys/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...auth, scope }),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !data?.key) {
        setWriteKeysError(formatApiFailure(res, data, 'Không thể làm mới API chỉnh sửa.'));
      } else {
        upsertWriteKeyItem(data.key as WriteKeyItem);
        setRevealedScopes(prev => ({ ...prev, [scope]: true }));
        setScopeTestState(prev => {
          const copy = { ...prev };
          delete copy[scope];
          return copy;
        });
        setWriteKeysNotice(
          `Đã làm mới khóa v${data.key.version} cho ${data.key.label}. Khóa cũ đã ngừng hoạt động.`
        );
      }
    } catch (err: any) {
      setWriteKeysError(err?.message || 'Lỗi kết nối khi làm mới API chỉnh sửa.');
    } finally {
      setBusyScope(null);
    }
  };

  const handleToggleLockWriteKey = async (item: WriteKeyItem) => {
    const nextLocked = !item.locked;
    setBusyScope(item.scope);
    setWriteKeysError(null);
    setWriteKeysNotice(null);
    try {
      const auth = await getAdminAuthPayload();
      const res = await fetch('/api/ext/admin/write-keys/lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...auth, scope: item.scope, locked: nextLocked }),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !data?.key) {
        setWriteKeysError(formatApiFailure(res, data, 'Không thể cập nhật trạng thái khóa API.'));
      } else {
        upsertWriteKeyItem(data.key as WriteKeyItem);
        setWriteKeysNotice(
          nextLocked
            ? `Đã tạm khóa API chỉnh sửa của ${data.key.label}. Extension sẽ bị từ chối ghi cho tới khi mở khóa.`
            : `Đã mở khóa API chỉnh sửa của ${data.key.label}.`
        );
      }
    } catch (err: any) {
      setWriteKeysError(err?.message || 'Lỗi kết nối khi cập nhật trạng thái khóa API.');
    } finally {
      setBusyScope(null);
    }
  };

  const handleQuickTestScopeKey = async (item: WriteKeyItem) => {
    if (!item.apiKey) return;
    setScopeTestState(prev => ({ ...prev, [item.scope]: { loading: true } }));
    try {
      const res = await fetch('/api/ext/health', {
        headers: { 'X-API-Key': item.apiKey },
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok) {
        setScopeTestState(prev => ({
          ...prev,
          [item.scope]: {
            loading: false,
            ok: false,
            message: formatApiFailure(res, data, `HTTP ${res.status}`),
          },
        }));
      } else {
        const permLabel = data.authScope?.canWrite ? 'Đọc + Chỉnh sửa' : 'Chỉ đọc';
        const scopeLabel = data.authScope?.deptName || item.label;
        setScopeTestState(prev => ({
          ...prev,
          [item.scope]: {
            loading: false,
            ok: true,
            message: `Hoạt động tốt · Quyền: ${permLabel} · Phạm vi: ${scopeLabel}`,
          },
        }));
      }
    } catch {
      setScopeTestState(prev => ({
        ...prev,
        [item.scope]: {
          loading: false,
          ok: false,
          message: 'Không thể kết nối máy chủ API để kiểm tra.',
        },
      }));
    }
  };

  const runConnectionTestWithKey = async (rawKey: string) => {
    const keyToUse = rawKey.trim();
    if (!keyToUse) {
      setTestError('Chưa có API Key để kiểm tra.');
      return;
    }
    setTestLoading(true);
    setTestError(null);
    setTestResult(null);
    try {
      const headers = { 'X-API-Key': keyToUse };
      const healthRes = await fetch('/api/ext/health', { headers });
      const healthData = await readJsonSafely(healthRes);

      if (!healthRes.ok || !healthData?.ok) {
        setTestError(formatApiFailure(healthRes, healthData, `HTTP ${healthRes.status}`));
        return;
      }

      const params = new URLSearchParams({ limit: '5', page: '1' });
      if (testDate.trim()) params.set('date', testDate.trim());
      // Respect scoped department key when querying sample procedures
      const scopedDeptId = healthData?.authScope?.deptId || '';
      const effectiveDeptId = scopedDeptId || testDeptOverride.trim();
      if (effectiveDeptId) params.set('deptId', effectiveDeptId);

      const procRes = await fetch(`/api/ext/procedures?${params.toString()}`, { headers });
      const procData = await readJsonSafely(procRes);

      if (!procRes.ok || !procData?.ok) {
        setTestError(formatApiFailure(procRes, procData, `HTTP ${procRes.status}`));
      } else {
        setTestResult({
          health: healthData,
          sampleProcedures: procData,
        });
      }
    } catch {
      setTestError('Không thể gọi thử API từ trình duyệt.');
    } finally {
      setTestLoading(false);
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    await runConnectionTestWithKey(testApiKey);
  };

  const copyRawText = async (text: string, onDone: () => void) => {
    try {
      await navigator.clipboard?.writeText(text);
      onDone();
    } catch {}
  };

  const copySnippet = async (text: string, tag: 'manifest' | 'background' | 'curl_read' | 'curl_write' | 'curl_orders_sync' | 'curl_doctor_exams_sync') => {
    await copyRawText(text, () => {
      setCopiedSnippet(tag);
      setTimeout(() => setCopiedSnippet(null), 2000);
    });
  };

  const adminWriteKey = useMemo(
    () => writeKeys.find(k => k.scope === 'admin') || null,
    [writeKeys]
  );
  const clinicalWriteKeys = useMemo(
    () => writeKeys.filter(k => k.scopeType === 'department' && k.deptType === 'CLINICAL'),
    [writeKeys]
  );
  const supportWriteKeys = useMemo(
    () => writeKeys.filter(k => k.scopeType === 'department' && k.deptType === 'SUPPORT'),
    [writeKeys]
  );
  const activeWriteKeyCount = useMemo(
    () => writeKeys.filter(k => k.exists && !k.locked).length,
    [writeKeys]
  );

  const manifestSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          manifest_version: 3,
          name: 'MedFlow HIS Sync',
          version: '2.0.0',
          permissions: ['storage'],
          host_permissions: [`${originUrl}/*`],
          background: {
            service_worker: 'background.js',
          },
        },
        null,
        2
      ),
    [originUrl]
  );

  const backgroundSnippet = useMemo(
    () => `const MEDFLOW_API_BASE = "${apiBaseUrl}";

async function callMedflowApi(path, { method = "GET", query = {}, body = null, apiKey = null } = {}) {
  let key = apiKey;
  if (!key) {
    const stored = await chrome.storage.local.get("medflowApiKey");
    key = stored.medflowApiKey;
  }
  if (!key) throw new Error("Chưa cấu hình MedFlow API Key");

  const qs = new URLSearchParams(query).toString();
  const url = \`\${MEDFLOW_API_BASE}\${path}\${qs ? "?" + qs : ""}\`;
  const headers = { "X-API-Key": key, "Accept": "application/json" };
  const init = { method, headers };

  if (body !== null && method !== "GET") {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const res = await fetch(url, init);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    const err = new Error(data.error || \`HTTP \${res.status}\`);
    err.status = res.status;
    err.current = data.current || null;
    throw err;
  }
  return data;
}

// 1. Đọc danh sách thủ thuật theo ngày (tự phân trang)
async function getAllMedflowProcedures(filters = {}) {
  let page = 1, all = [], hasMore = true;
  while (hasMore) {
    const res = await callMedflowApi("/procedures", {
      query: { ...filters, page: String(page), limit: "1000" }
    });
    all = all.concat(res.procedures || []);
    hasMore = Boolean(res.pagination?.hasMore);
    page = res.pagination?.nextPage || page + 1;
  }
  return all;
}

// 2. Tạo thủ thuật mới (cần API chỉnh sửa của khoa hoặc Admin)
const createProcedure = (payload) =>
  callMedflowApi("/procedures", { method: "POST", body: payload });

// 3. Cập nhật thủ thuật (truyền expectedUpdatedAt để tránh ghi đè dữ liệu mới hơn)
const updateProcedure = (appointmentId, patch, expectedUpdatedAt) =>
  callMedflowApi(\`/procedures/\${encodeURIComponent(appointmentId)}\`, {
    method: "PATCH",
    body: { ...patch, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }
  });

// 4. Xóa mềm thủ thuật (dữ liệu gốc vẫn an toàn và có thể khôi phục)
const deleteProcedure = (appointmentId, expectedUpdatedAt) =>
  callMedflowApi(\`/procedures/\${encodeURIComponent(appointmentId)}\`, {
    method: "DELETE",
    query: expectedUpdatedAt ? { expectedUpdatedAt } : {}
  });

// 5. Khôi phục thủ thuật đã xóa mềm
const restoreProcedure = (appointmentId) =>
  callMedflowApi(\`/procedures/\${encodeURIComponent(appointmentId)}/restore\`, {
    method: "POST"
  });

// 6. Đồng bộ hàng loạt 2 chiều (tối đa 100 thao tác mỗi lần)
const syncProceduresBatch = (operations) =>
  callMedflowApi("/procedures/sync", {
    method: "POST",
    body: { operations }
  });

// 7. Đồng bộ 1 nút tổng: Giờ chỉ định bác sĩ + XN / CĐHA / PHCN
// - XN / CĐHA / PHCN tự tạo ngầm phiếu gửi khám & nhảy thẳng thành lịch chờ chưa phân KTV
// - An toàn khi bấm lại nhiều lần (chống trùng theo hisOrderId hoặc bệnh nhân + thủ thuật + ngày)
const syncAllHisOrders = ({
  workingDeptId,
  workingDeptName,
  workingDate,
  orders,
  updateExistingTime = true,
  apiKey = null
}) =>
  callMedflowApi("/orders/sync", {
    method: "POST",
    apiKey,
    body: {
      workingDeptId,
      workingDeptName,
      workingDate,
      updateExistingTime,
      orders
    }
  });

// 8. Đồng bộ giờ khám bác sĩ (vào viện 3p, hàng ngày 3p, ra viện 2p, trưởng khoa khám lại 1p, :01/:02 không chặn giờ)
const syncDoctorExams = ({
  workingDeptId,
  workingDeptName,
  exams,
  admissionMinutes = 3,
  dailyMinutes = 5,
  dischargeMinutes = 2,
  headReviewMinutes = 1,
  apiKey = null
}) =>
  callMedflowApi("/doctor-exams/sync", {
    method: "POST",
    apiKey,
    body: {
      workingDeptId,
      workingDeptName,
      admissionMinutes,
      dailyMinutes,
      dischargeMinutes,
      headReviewMinutes,
      exams
    }
  });`,
    [apiBaseUrl]
  );

  const curlReadSnippet = useMemo(
    () =>
      `curl -H "X-API-Key: <API_KEY>" "${apiBaseUrl}/procedures?date=${
        activeDate || '2026-12-07'
      }&limit=200"`,
    [apiBaseUrl, activeDate]
  );

  const curlWriteSnippet = useMemo(
    () =>
      `curl -X PATCH "${apiBaseUrl}/procedures/<APPOINTMENT_ID>" \\
  -H "X-API-Key: <API_CHINH_SUA_KHOA_HOAC_ADMIN>" \\
  -H "Content-Type: application/json" \\
  -d '{"startTime":"08:30","endTime":"09:00","notes":"Đồng bộ từ HIS"}'`,
    [apiBaseUrl]
  );

  const curlOrdersSyncSnippet = useMemo(
    () =>
      `curl -X POST "${apiBaseUrl}/orders/sync" \\
  -H "X-API-Key: <API_CHINH_SUA_KHOA_HOAC_ADMIN>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "workingDeptId": "${currentDeptId || 'dept_noitonghop'}",
    "workingDate": "${activeDate || '2026-12-07'}",
    "updateExistingTime": true,
    "orders": [
      {
        "hisOrderId": "HIS-20261207-001",
        "patientCode": "BN000123",
        "procedureName": "Tổng phân tích tế bào máu ngoại vi",
        "orderTime": "07:45",
        "doctorName": "BS. Nguyễn Văn A"
      }
    ]
  }'`,
    [apiBaseUrl, activeDate, currentDeptId]
  );

  const curlDoctorExamsSyncSnippet = useMemo(
    () =>
      `curl -X POST "${apiBaseUrl}/doctor-exams/sync" \\
  -H "X-API-Key: <API_CHINH_SUA_KHOA_HOAC_ADMIN>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "workingDeptId": "${currentDeptId || 'dept_lao'}",
    "admissionMinutes": 3,
    "dailyMinutes": 5,
    "dischargeMinutes": 2,
    "headReviewMinutes": 1,
    "exams": [
      {
        "hisRecordId": "BV001141694",
        "patientCode": "BA26011292",
        "patientName": "NGUYỄN THỊ VÂN",
        "recordDateTime": "16/12/2026 09:55:00",
        "doctorName": "Nguyễn Tùng Lâm",
        "isAdmission": true
      },
      {
        "hisRecordId": "BV001141709",
        "patientCode": "BA26011292",
        "patientName": "NGUYỄN THỊ VÂN",
        "recordDateTime": "17/12/2026 08:19:00",
        "doctorName": "Nguyễn Tùng Lâm"
      },
      {
        "hisRecordId": "BV001145145",
        "patientCode": "BA26011292",
        "patientName": "NGUYỄN THỊ VÂN",
        "recordDateTime": "17/12/2026 17:16:00",
        "doctorName": "Vũ Thị Hương Lan",
        "isHeadReview": true
      },
      {
        "hisRecordId": "BV001147639",
        "patientCode": "BA26011292",
        "patientName": "NGUYỄN THỊ VÂN",
        "recordDateTime": "18/12/2026 08:19:01",
        "doctorName": "Nguyễn Tùng Lâm"
      },
      {
        "hisRecordId": "BV001155603",
        "patientCode": "BA26011292",
        "patientName": "NGUYỄN THỊ VÂN",
        "recordDateTime": "25/12/2026 13:38:00",
        "doctorName": "Vũ Thị Hương Lan",
        "note": "Bệnh nhân ổn định, giải quyết cho bệnh nhân ra viện"
      }
    ]
  }'`,
    [apiBaseUrl, currentDeptId]
  );

  const renderWriteKeyCard = (item: WriteKeyItem, isMasterAdmin = false) => {
    const isBusy = busyScope === item.scope;
    const isRevealed = Boolean(revealedScopes[item.scope]);
    const isCopied = copiedScope === item.scope;
    const isConfirmingRotate = confirmRotateScope === item.scope;
    const isCurrentDept = Boolean(currentDeptId && item.deptId === currentDeptId);
    const testStatus = scopeTestState[item.scope];

    const containerClass = isMasterAdmin
      ? 'bg-slate-900 text-white border-slate-700'
      : isCurrentDept
      ? 'bg-sky-50/60 border-sky-300 text-slate-900'
      : 'bg-white border-slate-200 text-slate-900';

    return (
      <div
        key={item.scope}
        className={`rounded-2xl border p-4 space-y-3 transition-colors ${containerClass}`}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <div
                className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                  isMasterAdmin
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                    : item.exists && !item.locked
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : item.locked
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                }`}
              >
                <KeyRound size={14} />
              </div>
              <span className="text-sm font-extrabold tracking-tight">{item.label}</span>
              {isCurrentDept && (
                <span className="text-[11px] font-bold text-sky-700 bg-sky-100 px-2 py-0.5 rounded-lg">
                  Khoa đang mở
                </span>
              )}
              {!item.exists ? (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                    isMasterAdmin
                      ? 'bg-white/10 text-slate-200 border-white/20'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  Chưa tạo
                </span>
              ) : item.locked ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg border bg-rose-50 text-rose-700 border-rose-200">
                  <Lock size={11} />
                  <span>Đã khóa</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg border bg-emerald-50 text-emerald-700 border-emerald-200">
                  <ShieldCheck size={11} />
                  <span>Đang hoạt động · v{item.version}</span>
                </span>
              )}
            </div>
            <p className={`text-[11px] ${isMasterAdmin ? 'text-slate-300' : 'text-slate-500'}`}>
              {isMasterAdmin
                ? 'Quyền đọc & chỉnh sửa thủ thuật của toàn bộ 9 khoa trên hệ thống.'
                : `Mã phạm vi: ${item.scope} · Chỉ được đọc và chỉnh sửa thủ thuật của ${item.label}.`}
              {item.exists && item.rotatedAt
                ? ` · Làm mới lúc ${formatViDateTime(item.rotatedAt)}`
                : item.exists && item.createdAt
                ? ` · Tạo lúc ${formatViDateTime(item.createdAt)}`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!item.exists ? (
              <button
                type="button"
                onClick={() => void handleCreateWriteKey(item.scope)}
                disabled={isBusy}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  isMasterAdmin
                    ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                    : 'bg-sky-600 hover:bg-sky-700 text-white'
                }`}
              >
                {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />}
                <span>{isMasterAdmin ? 'Tạo API chỉnh sửa Admin' : 'Tạo API chỉnh sửa'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmRotateScope(isConfirmingRotate ? null : item.scope)}
                  disabled={isBusy}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-50 ${
                    isMasterAdmin
                      ? 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                      : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                  }`}
                >
                  <RefreshCw size={12} className={isBusy ? 'animate-spin' : ''} />
                  <span>Làm mới</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleLockWriteKey(item)}
                  disabled={isBusy}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-50 ${
                    item.locked
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                      : isMasterAdmin
                      ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border-rose-400/40'
                      : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                  }`}
                >
                  {item.locked ? <Unlock size={12} /> : <Lock size={12} />}
                  <span>{item.locked ? 'Mở khóa' : 'Khóa API'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {item.exists && item.apiKey && (
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <div
              className={`flex-1 min-w-[200px] px-3 py-2 rounded-xl font-mono text-xs break-all select-all border ${
                isMasterAdmin
                  ? 'bg-slate-950/70 border-slate-700 text-sky-200'
                  : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              {maskKey(item.apiKey, isRevealed)}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setRevealedScopes(prev => ({ ...prev, [item.scope]: !isRevealed }))}
                className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  isMasterAdmin
                    ? 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title={isRevealed ? 'Ẩn Key' : 'Hiện Key'}
              >
                {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                <span className="hidden sm:inline">{isRevealed ? 'Ẩn' : 'Hiện'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleQuickTestScopeKey(item)}
                disabled={testStatus?.loading}
                className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-50 ${
                  isMasterAdmin
                    ? 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title="Kiểm tra quyền khóa"
              >
                {testStatus?.loading ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                <span className="hidden sm:inline">Kiểm tra</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void copyRawText(item.apiKey!, () => {
                    setCopiedScope(item.scope);
                    setTimeout(() => setCopiedScope(null), 2000);
                  });
                }}
                className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isMasterAdmin
                    ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {isCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{isCopied ? 'Đã copy' : 'Copy'}</span>
              </button>
            </div>
          </div>
        )}

        {item.exists && !item.apiKey && (
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-medium text-amber-800">
            Không thể giải mã khóa hiện tại (có thể do thay đổi khóa bảo mật máy chủ). Hãy bấm <strong>Làm mới</strong> để cấp khóa mới.
          </div>
        )}

        {isConfirmingRotate && (
          <div
            className={`p-3 rounded-xl border flex items-center justify-between gap-3 flex-wrap text-xs ${
              isMasterAdmin
                ? 'bg-amber-500/15 border-amber-400/40 text-amber-100'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <span className="font-medium">
              Đổi khóa mới sẽ <strong>vô hiệu hóa ngay lập tức</strong> khóa cũ trên Extension đang dùng. Tiếp tục?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmRotateScope(null)}
                className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                  isMasterAdmin
                    ? 'bg-white/10 hover:bg-white/20 border-white/20 text-white'
                    : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleRotateWriteKey(item.scope)}
                disabled={isBusy}
                className="px-3 py-1.5 rounded-lg font-bold bg-amber-600 hover:bg-amber-700 text-white cursor-pointer disabled:opacity-50"
              >
                Xác nhận làm mới
              </button>
            </div>
          </div>
        )}

        {testStatus && !testStatus.loading && testStatus.message && (
          <div
            className={`px-3 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border ${
              testStatus.ok
                ? isMasterAdmin
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : isMasterAdmin
                ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {testStatus.ok ? <Check size={13} className="shrink-0" /> : <AlertCircle size={13} className="shrink-0" />}
            <span>{testStatus.message}</span>
          </div>
        )}
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Webhook size={20} />
            </div>
            <div>
              <h2 className="text-base font-black uppercase tracking-tight">
                API Extension &amp; Đồng bộ 2 chiều
              </h2>
              <p className="text-xs text-slate-300">
                Chỉ Quản trị viên được quản lý · Khóa chỉ đọc cố định &amp; khóa chỉnh sửa theo từng khoa / Admin
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        {!isAdmin ? (
          <div className="p-8 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <ShieldAlert size={28} />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-black text-slate-900 uppercase">
                Không có quyền truy cập
              </h3>
              <p className="text-xs text-slate-600">
                Chỉ tài khoản Quản trị viên (Admin) mới được phép xem, tạo, làm mới hoặc khóa API kết nối Extension.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-5 scrollbar-thin">
            {/* Base URL Bar */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono text-xs text-slate-800 overflow-x-auto">
                <Link2 size={14} className="text-sky-600 shrink-0" />
                <span className="select-all whitespace-nowrap">{apiBaseUrl}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void copyRawText(apiBaseUrl, () => {
                    setCopiedUrl(true);
                    setTimeout(() => setCopiedUrl(false), 2000);
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 shrink-0 cursor-pointer"
              >
                {copiedUrl ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                <span>{copiedUrl ? 'Đã copy Link' : 'Copy Base URL'}</span>
              </button>
            </div>

            {/* Section Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveSection('write')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeSection === 'write'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <KeyRound size={14} />
                <span>API Chỉnh sửa 2 chiều ({activeWriteKeyCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('readonly')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeSection === 'readonly'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <ShieldCheck size={14} />
                <span>API Đọc cố định</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('docs')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeSection === 'docs'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Play size={14} />
                <span>Kiểm tra &amp; Code mẫu</span>
              </button>
            </div>

            {/* SECTION 1: Scoped Write API Keys */}
            {activeSection === 'write' && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 flex-wrap bg-sky-50 border border-sky-200 rounded-2xl p-4">
                  <div className="space-y-1 max-w-2xl">
                    <h3 className="text-xs font-black text-sky-900 uppercase">
                      Quản lý khóa đồng bộ 2 chiều theo khoa
                    </h3>
                    <p className="text-xs text-sky-800 leading-relaxed">
                      Mỗi khoa có <strong>1 API riêng</strong> chỉ chỉnh sửa được thủ thuật thuộc khoa đó. Khóa sau khi Admin bấm tạo sẽ <strong>giữ cố định</strong> trên mọi máy tính cho đến khi Admin bấm <strong>Làm mới</strong> hoặc <strong>Khóa API</strong>. Xóa qua API luôn là xóa mềm để bảo toàn dữ liệu gốc.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadWriteKeys()}
                    disabled={writeKeysLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-sky-100 border border-sky-200 rounded-xl text-xs font-bold text-sky-800 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={writeKeysLoading ? 'animate-spin' : ''} />
                    <span>Tải lại danh sách</span>
                  </button>
                </div>

                {writeKeysError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{writeKeysError}</span>
                  </div>
                )}

                {writeKeysNotice && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-semibold text-emerald-800 flex items-center gap-2">
                    <Check size={15} className="shrink-0" />
                    <span>{writeKeysNotice}</span>
                  </div>
                )}

                {writeKeysLoading && writeKeys.length === 0 ? (
                  <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-center gap-2.5 text-xs font-bold text-slate-600">
                    <Loader2 size={16} className="animate-spin text-sky-600" />
                    <span>Đang tải danh sách API chỉnh sửa...</span>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {adminWriteKey && (
                      <div className="space-y-2">
                        <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
                          API Quản trị (Toàn viện)
                        </h4>
                        {renderWriteKeyCard(adminWriteKey, true)}
                      </div>
                    )}

                    {clinicalWriteKeys.length > 0 && (
                      <div className="space-y-2.5">
                        <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
                          Khối Điều trị Lâm sàng
                        </h4>
                        <div className="space-y-2.5">
                          {clinicalWriteKeys.map(item => renderWriteKeyCard(item, false))}
                        </div>
                      </div>
                    )}

                    {supportWriteKeys.length > 0 && (
                      <div className="space-y-2.5">
                        <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
                          Chuyên khoa Hỗ trợ
                        </h4>
                        <div className="space-y-2.5">
                          {supportWriteKeys.map(item => renderWriteKeyCard(item, false))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SECTION 2: Fixed Read-Only Key (preserved intact) */}
            {activeSection === 'readonly' && (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold text-slate-900">
                        API Key chỉ đọc cố định của hệ thống
                      </div>
                      {keyMeta?.createdAt && (
                        <div className="text-[11px] text-slate-500">
                          Khởi tạo cố định lúc {formatViDateTime(keyMeta.createdAt)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                        <Lock size={12} />
                        <span>Chỉ đọc · Cố định</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadFixedApiKey()}
                        disabled={keyLoading}
                        className="flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-sky-300 rounded-xl text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={keyLoading ? 'animate-spin' : ''} />
                        <span>Tải lại</span>
                      </button>
                    </div>
                  </div>

                  {keyLoading && !fixedApiKey ? (
                    <div className="p-4 bg-white border border-slate-200 rounded-2xl flex items-center gap-2.5 text-xs font-bold text-slate-600">
                      <Loader2 size={15} className="animate-spin text-sky-600" />
                      <span>Đang tải API Key cố định...</span>
                    </div>
                  ) : keyError ? (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-semibold text-rose-700 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <AlertCircle size={15} className="shrink-0" />
                        <span>{keyError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadFixedApiKey()}
                        className="px-3 py-1.5 bg-white border border-rose-200 hover:bg-rose-100 rounded-xl text-xs font-bold text-rose-700 shrink-0 cursor-pointer"
                      >
                        Thử lại
                      </button>
                    </div>
                  ) : fixedApiKey ? (
                    <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-xs font-black text-emerald-800">
                          <ShieldCheck size={15} />
                          <span>
                            {keyMeta?.mode === 'env'
                              ? 'Đang dùng khóa cố định từ biến môi trường máy chủ'
                              : 'Khóa cố định vĩnh viễn — chỉ đọc toàn viện, không thể chỉnh sửa'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setRevealKey(prev => !prev)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100 text-slate-700 border border-emerald-300 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            {revealKey ? <EyeOff size={13} /> : <Eye size={13} />}
                            <span>{revealKey ? 'Ẩn Key' : 'Hiện Key'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTestApiKey(fixedApiKey);
                              setActiveSection('docs');
                              setActiveDocTab('tester');
                              void runConnectionTestWithKey(fixedApiKey);
                            }}
                            disabled={testLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {testLoading ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                            <span>Kiểm tra ngay</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void copyRawText(fixedApiKey, () => {
                                setCopiedKey(true);
                                setTimeout(() => setCopiedKey(false), 2000);
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                          >
                            {copiedKey ? <Check size={14} /> : <Copy size={14} />}
                            <span>{copiedKey ? 'Đã copy Key' : 'Copy API Key'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-2.5 bg-white border border-emerald-200 rounded-xl font-mono text-xs text-slate-900 break-all select-all">
                        {maskKey(fixedApiKey, revealKey, 10)}
                      </div>

                      <p className="text-[11px] font-medium text-emerald-900">
                        Khóa này chỉ có quyền đọc dữ liệu thủ thuật &amp; bệnh nhân (bị chặn mọi thao tác tạo/sửa/xóa). Dùng khi bạn chỉ muốn Extension đối chiếu lịch mà không chỉnh sửa dữ liệu.
                      </p>
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            {/* SECTION 3: Tester, Endpoints & Extension Sample Code */}
            {activeSection === 'docs' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-200 pb-2 flex-wrap">
                  {[
                    { id: 'tester', label: 'Kiểm tra trực tiếp API' },
                    { id: 'endpoints', label: 'Danh sách Endpoints (2 chiều)' },
                    { id: 'extension', label: 'Mã mẫu Extension' },
                  ].map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveDocTab(t.id as 'tester' | 'endpoints' | 'extension')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        activeDocTab === t.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {activeDocTab === 'tester' && (
                  <div className="space-y-4">
                    <form onSubmit={handleRunTest} className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                            Chọn nhanh khóa kiểm tra
                          </label>
                          <select
                            value={testApiKey}
                            onChange={e => setTestApiKey(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:border-sky-500"
                          >
                            <option value="">-- Dán khóa thủ công hoặc chọn bên dưới --</option>
                            {fixedApiKey && (
                              <option value={fixedApiKey}>Khóa chỉ đọc cố định (Toàn viện)</option>
                            )}
                            {writeKeys
                              .filter(k => k.exists && k.apiKey)
                              .map(k => (
                                <option key={k.scope} value={k.apiKey!}>
                                  {k.label} {k.locked ? '(Đã khóa)' : `(Chỉnh sửa · v${k.version})`}
                                </option>
                              ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                            Ngày lọc (YYYY-MM-DD)
                          </label>
                          <input
                            type="text"
                            placeholder="Để trống = tất cả"
                            value={testDate}
                            onChange={e => setTestDate(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-sky-500"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                            API Key dùng kiểm tra
                          </label>
                          <input
                            type="password"
                            placeholder="Nhập hoặc chọn khóa ở trên"
                            value={testApiKey}
                            onChange={e => setTestApiKey(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-sky-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                            Mã khoa lọc (tùy chọn)
                          </label>
                          <input
                            type="text"
                            placeholder="Ví dụ: dept_lao"
                            value={testDeptOverride}
                            onChange={e => setTestDeptOverride(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-sky-500"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-3 flex-wrap">
                        <button
                          type="submit"
                          disabled={testLoading}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {testLoading ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                          <span>Chạy kiểm tra (Chỉ đọc)</span>
                        </button>
                        <span className="text-[11px] text-slate-500">
                          Kiểm tra an toàn, không tạo/sửa dữ liệu trên hệ thống.
                        </span>
                      </div>
                      {testError && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                          <AlertCircle size={14} className="shrink-0" />
                          <span>{testError}</span>
                        </div>
                      )}
                    </form>

                    {testResult && (
                      <div className="space-y-3">
                        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 flex-wrap text-xs">
                          <div className="flex items-center gap-2 font-black text-emerald-800">
                            <ShieldCheck size={15} />
                            <span>
                              Xác thực hợp lệ · Phạm vi: {testResult.health?.authScope?.deptName || 'Tất cả'}
                            </span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-lg font-bold border ${
                              testResult.health?.authScope?.canWrite
                                ? 'bg-sky-100 text-sky-800 border-sky-200'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {testResult.health?.authScope?.canWrite ? 'Quyền: Đọc & Chỉnh sửa' : 'Quyền: Chỉ đọc'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                            <div className="text-[10px] font-black text-emerald-700 uppercase">Tổng thủ thuật DB</div>
                            <div className="text-lg font-black text-emerald-900 tabular-nums">
                              {testResult.health?.counts?.appointments ?? 0}
                            </div>
                          </div>
                          <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                            <div className="text-[10px] font-black text-sky-700 uppercase">Bệnh nhân DB</div>
                            <div className="text-lg font-black text-sky-900 tabular-nums">
                              {testResult.health?.counts?.patients ?? 0}
                            </div>
                          </div>
                          <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
                            <div className="text-[10px] font-black text-indigo-700 uppercase">Khớp lọc</div>
                            <div className="text-lg font-black text-indigo-900 tabular-nums">
                              {testResult.sampleProcedures?.pagination?.totalItems ?? 0}
                            </div>
                          </div>
                          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                            <div className="text-[10px] font-black text-slate-600 uppercase">Danh mục TT</div>
                            <div className="text-lg font-black text-slate-900 tabular-nums">
                              {testResult.health?.counts?.procedures ?? 0}
                            </div>
                          </div>
                        </div>
                        <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-2xl font-mono text-[11px] max-h-64 overflow-auto">
                          {JSON.stringify(testResult.sampleProcedures, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {activeDocTab === 'endpoints' && (
                  <div className="space-y-4 text-xs text-slate-700">
                    <div className="space-y-2">
                      <div className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
                        Nhóm API Chỉnh sửa 2 chiều (Yêu cầu khóa chỉnh sửa khoa hoặc Admin)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 border border-emerald-300 bg-emerald-50/50 rounded-2xl space-y-1 sm:col-span-2">
                          <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px]">POST</span>
                            <span>/api/ext/orders/sync</span>
                            <span className="text-[10px] font-sans font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-lg">
                              Đồng bộ 1 nút tổng HIS
                            </span>
                          </div>
                          <p className="text-slate-600">
                            Nhận <span className="font-mono">{'{ workingDeptId, workingDeptName, workingDate, updateExistingTime, orders[] }'}</span> (tối đa 200 chỉ định/lần).
                            Tự động tạo ngầm phiếu gửi khám và đẩy chỉ định <strong>Xét nghiệm</strong>, <strong>CĐHA</strong>, <strong>PHCN</strong> sang đúng khoa ở trạng thái <strong>Chờ phân KTV</strong> (không gán sẵn KTV), giữ nguyên KTV/máy nếu đã phân trước đó.
                            Chống trùng theo <span className="font-mono">hisOrderId</span> hoặc bệnh nhân + thủ thuật + ngày.
                          </p>
                        </div>
                        <div className="p-3.5 border border-indigo-300 bg-indigo-50/50 rounded-2xl space-y-1 sm:col-span-2">
                          <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px]">POST</span>
                            <span>/api/ext/doctor-exams/sync</span>
                            <span className="text-[10px] font-sans font-bold text-indigo-800 bg-indigo-100 px-2 py-0.5 rounded-lg">
                              Giờ khám bác sĩ (tách riêng)
                            </span>
                          </div>
                          <p className="text-slate-600">
                            Nhận <span className="font-mono">{'{ workingDeptId, admissionMinutes, dailyMinutes, dischargeMinutes, headReviewMinutes, exams[] }'}</span> (tối đa 500 phiếu/lần).
                            Lưu tách biệt khỏi thủ thuật BN (không ảnh hưởng dữ liệu cũ): <strong>Vào viện 3 phút</strong> &amp; <strong>Hàng ngày 5 phút</strong> (chặn trước — thủ thuật cùng khoa phải làm sau giờ khám này trên BN đó), <strong>BS trưởng khoa khám lại 1 phút</strong> (<span className="font-mono">isHeadReview</span> hoặc tự nhận diện phiếu phát sinh khác BS / ghi chú trống), <strong>Ra viện 2 phút</strong>; chỉ cảnh báo khi giờ khám trùng <strong>thủ thuật</strong> (giờ khám trùng giờ khám không cảnh báo);
                            phiếu có đuôi giây <span className="font-mono">:01</span> (T7) / <span className="font-mono">:02</span> (CN) chuyển sang hiển thị cuối tuần và <strong>không chặn giờ bận</strong>.
                            Hỗ trợ đọc lại qua <span className="font-mono">GET /api/ext/doctor-exams?date=YYYY-MM-DD</span>.
                          </p>
                        </div>
                        <div className="p-3.5 border border-sky-200 bg-sky-50/40 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-sky-600 text-white mr-1.5 text-[10px]">POST</span>
                            /api/ext/procedures
                          </div>
                          <p className="text-slate-600">
                            Tạo thủ thuật mới. Khóa khoa tự gán/giới hạn đúng <span className="font-mono">deptId</span> của khoa.
                          </p>
                        </div>
                        <div className="p-3.5 border border-sky-200 bg-sky-50/40 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-amber-600 text-white mr-1.5 text-[10px]">PATCH</span>
                            /api/ext/procedures/:id
                          </div>
                          <p className="text-slate-600">
                            Cập nhật giờ, nhân sự, máy, ghi chú, trạng thái. Hỗ trợ <span className="font-mono">expectedUpdatedAt</span> tránh ghi đè xung đột (HTTP 409).
                          </p>
                        </div>
                        <div className="p-3.5 border border-sky-200 bg-sky-50/40 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-rose-600 text-white mr-1.5 text-[10px]">DELETE</span>
                            /api/ext/procedures/:id
                          </div>
                          <p className="text-slate-600">
                            Xóa mềm (<span className="font-mono">isDeleted: true</span>), dữ liệu gốc vẫn còn nguyên và có thể khôi phục bằng <span className="font-mono">POST /procedures/:id/restore</span>.
                          </p>
                        </div>
                        <div className="p-3.5 border border-sky-200 bg-sky-50/40 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-600 text-white mr-1.5 text-[10px]">POST</span>
                            /api/ext/procedures/sync
                          </div>
                          <p className="text-slate-600">
                            Đồng bộ hàng loạt tối đa 100 thao tác <span className="font-mono">create | update | delete | restore</span> trong 1 request.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
                        Nhóm API Đọc dữ liệu (Dùng được cả khóa chỉ đọc và khóa chỉnh sửa)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/procedures</div>
                          <p className="text-slate-600">Truy vấn thủ thuật theo ngày, khoa, bệnh nhân, loại thủ thuật (khóa khoa tự động cô lập dữ liệu khoa đó).</p>
                        </div>
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/procedures/changes</div>
                          <p className="text-slate-600">Xem biến động NEW / MODIFIED / DELETED so với mốc chốt (?date=&amp;deptId=).</p>
                        </div>
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/meta</div>
                          <p className="text-slate-600">Danh mục khoa, danh mục thủ thuật, và nhân sự.</p>
                        </div>
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/patients · /health</div>
                          <p className="text-slate-600">Danh sách bệnh nhân phân trang và kiểm tra quyền/số lượng bản ghi.</p>
                        </div>
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="font-bold text-slate-800">Ví dụ cURL đọc dữ liệu</span>
                        <button
                          type="button"
                          onClick={() => void copySnippet(curlReadSnippet, 'curl_read')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          {copiedSnippet === 'curl_read' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          <span>{copiedSnippet === 'curl_read' ? 'Đã copy' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                        {curlReadSnippet}
                      </pre>
                    </div>

                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="font-bold text-slate-800">Ví dụ cURL cập nhật thủ thuật (2 chiều)</span>
                        <button
                          type="button"
                          onClick={() => void copySnippet(curlWriteSnippet, 'curl_write')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          {copiedSnippet === 'curl_write' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          <span>{copiedSnippet === 'curl_write' ? 'Đã copy' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                        {curlWriteSnippet}
                      </pre>
                    </div>

                    <div className="border border-emerald-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                        <span className="font-bold text-emerald-900">Ví dụ cURL đồng bộ 1 nút tổng (/orders/sync)</span>
                        <button
                          type="button"
                          onClick={() => void copySnippet(curlOrdersSyncSnippet, 'curl_orders_sync')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-emerald-200 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          {copiedSnippet === 'curl_orders_sync' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          <span>{copiedSnippet === 'curl_orders_sync' ? 'Đã copy' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                        {curlOrdersSyncSnippet}
                      </pre>
                    </div>

                    <div className="border border-indigo-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between">
                        <span className="font-bold text-indigo-900">Ví dụ cURL đồng bộ giờ khám bác sĩ (/doctor-exams/sync)</span>
                        <button
                          type="button"
                          onClick={() => void copySnippet(curlDoctorExamsSyncSnippet, 'curl_doctor_exams_sync')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          {copiedSnippet === 'curl_doctor_exams_sync' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          <span>{copiedSnippet === 'curl_doctor_exams_sync' ? 'Đã copy' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                        {curlDoctorExamsSyncSnippet}
                      </pre>
                    </div>
                  </div>
                )}

                {activeDocTab === 'extension' && (
                  <div className="space-y-3 text-xs">
                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="font-bold text-slate-800">manifest.json</span>
                        <button
                          type="button"
                          onClick={() => void copySnippet(manifestSnippet, 'manifest')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          {copiedSnippet === 'manifest' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          <span>{copiedSnippet === 'manifest' ? 'Đã copy' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                        {manifestSnippet}
                      </pre>
                    </div>

                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="font-bold text-slate-800">background.js (Đọc &amp; Chỉnh sửa 2 chiều)</span>
                        <button
                          type="button"
                          onClick={() => void copySnippet(backgroundSnippet, 'background')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          {copiedSnippet === 'background' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          <span>{copiedSnippet === 'background' ? 'Đã copy' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-96">
                        {backgroundSnippet}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
