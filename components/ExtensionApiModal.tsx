import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { UserAccount, UserRole } from '../types';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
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

export const ExtensionApiModal: React.FC<ExtensionApiModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeDate,
  currentDeptId,
}) => {
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [fixedApiKey, setFixedApiKey] = useState<string | null>(null);
  const [keyMeta, setKeyMeta] = useState<FixedKeyMetadata | null>(null);
  const [revealKey, setRevealKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [testApiKey, setTestApiKey] = useState('');
  const [testDate, setTestDate] = useState(activeDate || '');
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    health: any;
    sampleProcedures: any;
  } | null>(null);

  const [showAdvancedDocs, setShowAdvancedDocs] = useState(false);
  const [activeDocTab, setActiveDocTab] = useState<'tester' | 'endpoints' | 'extension'>('tester');
  const [copiedSnippet, setCopiedSnippet] = useState<'manifest' | 'background' | 'curl' | null>(null);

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

  const loadFixedApiKey = useCallback(async () => {
    if (!isAdmin) return;
    const username = currentUser?.username?.trim() || '';
    const password = currentUser?.password?.trim() || '';
    if (!username || !password) {
      setKeyError('Phiên đăng nhập quản trị viên thiếu thông tin xác thực. Vui lòng đăng xuất và đăng nhập lại.');
      return;
    }

    setKeyLoading(true);
    setKeyError(null);
    try {
      const authDigest = await computeAdminSessionDigest(username, password);
      const res = await fetch('/api/ext/admin/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, authDigest }),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !data?.apiKey) {
        setKeyError(formatApiFailure(res, data, 'Không thể tải API Key cố định từ máy chủ.'));
      } else {
        setFixedApiKey(data.apiKey);
        setTestApiKey(data.apiKey);
        setKeyMeta({
          mode: data.mode === 'env' ? 'env' : 'fixed',
          keyPrefix: data.keyPrefix || null,
          createdAt: data.createdAt || null,
          createdBy: data.createdBy || null,
        });
      }
    } catch {
      setKeyError('Không thể kết nối máy chủ API.');
    } finally {
      setKeyLoading(false);
    }
  }, [isAdmin, currentUser?.username, currentUser?.password]);

  useEffect(() => {
    if (!isOpen) return;
    setRevealKey(false);
    setCopiedKey(false);
    setCopiedUrl(false);
    setTestDate(activeDate || '');
    setTestError(null);
    setTestResult(null);
    if (isAdmin) {
      void loadFixedApiKey();
    }
  }, [isOpen, isAdmin, activeDate, loadFixedApiKey]);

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
      const params = new URLSearchParams({ limit: '5', page: '1' });
      if (testDate.trim()) params.set('date', testDate.trim());
      if (currentDeptId) params.set('deptId', currentDeptId);

      const [healthRes, procRes] = await Promise.all([
        fetch('/api/ext/health', { headers }),
        fetch(`/api/ext/procedures?${params.toString()}`, { headers }),
      ]);
      const [healthData, procData] = await Promise.all([
        readJsonSafely(healthRes),
        readJsonSafely(procRes),
      ]);

      if (!healthRes.ok || !healthData?.ok) {
        setTestError(formatApiFailure(healthRes, healthData, `HTTP ${healthRes.status}`));
      } else if (!procRes.ok || !procData?.ok) {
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

  const copyText = async (text: string, tag: 'manifest' | 'background' | 'curl') => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedSnippet(tag);
      setTimeout(() => setCopiedSnippet(null), 2000);
    } catch {}
  };

  const maskedKeyDisplay = useMemo(() => {
    if (!fixedApiKey) return '';
    if (revealKey) return fixedApiKey;
    const prefix = fixedApiKey.slice(0, 10);
    return `${prefix}${'•'.repeat(28)}`;
  }, [fixedApiKey, revealKey]);

  const manifestSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          manifest_version: 3,
          name: 'MedFlow HIS Reader',
          version: '1.0.0',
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

async function fetchMedflowEndpoint(path, query = {}) {
  const { medflowApiKey } = await chrome.storage.local.get("medflowApiKey");
  if (!medflowApiKey) throw new Error("Chưa cấu hình MedFlow API Key");

  const qs = new URLSearchParams(query).toString();
  const url = \`\${MEDFLOW_API_BASE}\${path}\${qs ? "?" + qs : ""}\`;

  const res = await fetch(url, {
    method: "GET",
    headers: {
      "X-API-Key": medflowApiKey,
      "Accept": "application/json"
    }
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || \`HTTP \${res.status}\`);
  }
  return data;
}

// Lấy toàn bộ thủ thuật theo ngày (tự phân trang hết dữ liệu)
async function getAllMedflowProcedures(filters = {}) {
  let page = 1;
  let allProcedures = [];
  let hasMore = true;

  while (hasMore) {
    const res = await fetchMedflowEndpoint("/procedures", {
      ...filters,
      page: String(page),
      limit: "1000"
    });
    allProcedures = allProcedures.concat(res.procedures || []);
    hasMore = Boolean(res.pagination?.hasMore);
    page = res.pagination?.nextPage || page + 1;
  }
  return allProcedures;
}`,
    [apiBaseUrl]
  );

  const curlSnippet = useMemo(
    () =>
      `curl -H "X-API-Key: <API_KEY_CO_DINH>" "${apiBaseUrl}/procedures?date=${
        activeDate || '2026-12-07'
      }&limit=200"`,
    [apiBaseUrl, activeDate]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Webhook size={20} />
            </div>
            <div>
              <h2 className="text-base font-black uppercase tracking-tight">
                API Extension (Khóa cố định)
              </h2>
              <p className="text-xs text-slate-300">
                Chỉ tài khoản Quản trị viên được xem · Chỉ đọc dữ liệu thủ thuật &amp; bệnh nhân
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
                Chỉ tài khoản Quản trị viên (Admin) mới được phép xem API Key và cấu hình kết nối Extension.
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
            {/* Bước 1: Địa chỉ API */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <span className="w-5 h-5 rounded-full bg-sky-600 text-white flex items-center justify-center text-[11px] font-black">
                    1
                  </span>
                  <span>Địa chỉ API (dán vào Extension)</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                    <Lock size={12} />
                    <span>1 Key cố định duy nhất</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadFixedApiKey()}
                    disabled={keyLoading}
                    className="flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-sky-300 rounded-xl text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={keyLoading ? 'animate-spin' : ''} />
                    <span>Làm mới</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono text-xs text-slate-800 overflow-x-auto">
                  <Link2 size={14} className="text-sky-600 shrink-0" />
                  <span className="select-all whitespace-nowrap">{apiBaseUrl}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard?.writeText(apiBaseUrl);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 2000);
                    } catch {}
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 shrink-0 cursor-pointer"
                >
                  {copiedUrl ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copiedUrl ? 'Đã copy' : 'Copy Link'}</span>
                </button>
              </div>
            </div>

            {/* Bước 2: 1 API Key cố định duy nhất (không form nhập mật khẩu, không đổi/xoá) */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <span className="w-5 h-5 rounded-full bg-sky-600 text-white flex items-center justify-center text-[11px] font-black">
                    2
                  </span>
                  <span>API Key cố định của hệ thống</span>
                </div>
                {keyMeta?.createdAt && (
                  <span className="text-[11px] text-slate-500">
                    Khởi tạo cố định lúc {new Date(keyMeta.createdAt).toLocaleString('vi-VN')}
                  </span>
                )}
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
                          : 'Khóa cố định vĩnh viễn — dùng chung trên mọi máy tính'}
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
                        onClick={async () => {
                          try {
                            await navigator.clipboard?.writeText(fixedApiKey);
                            setCopiedKey(true);
                            setTimeout(() => setCopiedKey(false), 2000);
                          } catch {}
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                      >
                        {copiedKey ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedKey ? 'Đã copy Key' : 'Copy API Key'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-2.5 bg-white border border-emerald-200 rounded-xl font-mono text-xs text-slate-900 break-all select-all">
                    {maskedKeyDisplay}
                  </div>

                  <p className="text-[11px] font-medium text-emerald-900">
                    Khóa này đã được khóa cố định vĩnh viễn và không thể thay đổi. Khi dùng máy tính khác, bạn chỉ cần đăng nhập bằng tài khoản Quản trị viên để xem và sao chép lại đúng khóa này.
                  </p>
                </div>
              ) : null}
            </div>

            {/* Kết quả kiểm tra nhanh */}
            {testError && !showAdvancedDocs && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{testError}</span>
              </div>
            )}

            {testResult && !showAdvancedDocs && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2">
                <div className="text-xs font-black text-emerald-800 flex items-center gap-1.5">
                  <Check size={15} />
                  <span>
                    API hoạt động tốt! Tổng {testResult.health?.counts?.appointments ?? 0} thủ thuật ·{' '}
                    {testResult.health?.counts?.patients ?? 0} bệnh nhân trên hệ thống.
                  </span>
                </div>
              </div>
            )}

            {/* Bước 3: Kiểm tra API & Tài liệu chi tiết */}
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvancedDocs(prev => !prev)}
                className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-extrabold text-slate-700 cursor-pointer"
              >
                <span>Kiểm tra API &amp; Hướng dẫn kết nối cho Extension (Endpoints, Code mẫu)</span>
                {showAdvancedDocs ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {showAdvancedDocs && (
                <div className="p-4 space-y-4 border-t border-slate-200">
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                    {[
                      { id: 'tester', label: 'Kiểm tra trực tiếp API' },
                      { id: 'endpoints', label: 'Danh sách Endpoints' },
                      { id: 'extension', label: 'Mã mẫu Extension' },
                    ].map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveDocTab(t.id as any)}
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
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                              API Key dùng kiểm tra
                            </label>
                            <input
                              type="password"
                              placeholder="Tự động điền API Key cố định"
                              value={testApiKey}
                              onChange={e => setTestApiKey(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-sky-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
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
                        <div className="flex items-center gap-3">
                          <button
                            type="submit"
                            disabled={testLoading}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {testLoading ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                            <span>Chạy thử API</span>
                          </button>
                          {currentDeptId && (
                            <span className="text-[11px] text-slate-500">
                              Lọc khoa: <span className="font-mono font-bold">{currentDeptId}</span>
                            </span>
                          )}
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
                    <div className="space-y-3 text-xs text-slate-700">
                      <div className="p-3.5 border border-slate-200 rounded-2xl space-y-2">
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold mr-2">
                            GET
                          </span>
                          <span className="font-mono font-bold text-slate-900">/api/ext/procedures</span>
                        </div>
                        <p className="text-slate-600">
                          Lấy toàn bộ thủ thuật đầy đủ bệnh nhân, ngày thực hiện, loại thủ thuật (Hành chính/Lâm sàng), bác sĩ, máy. Tham số:{' '}
                          <span className="font-mono">date, startDate, endDate, deptId, category, patientCode, page, limit</span>.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/procedures/changes</div>
                          <p className="text-slate-600">Xem biến động NEW / MODIFIED / DELETED so với mốc chốt (?date=&amp;deptId=).</p>
                        </div>
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/meta</div>
                          <p className="text-slate-600">Danh mục khoa, danh mục thủ thuật, và nhân sự.</p>
                        </div>
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/patients</div>
                          <p className="text-slate-600">Danh sách bệnh nhân phân trang (?deptId=&amp;status=&amp;search=).</p>
                        </div>
                        <div className="p-3.5 border border-slate-200 rounded-2xl space-y-1">
                          <div className="font-mono font-bold text-slate-900">GET /api/ext/health</div>
                          <p className="text-slate-600">Kiểm tra API Key và đếm tổng số bản ghi DB.</p>
                        </div>
                      </div>
                      <div className="border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                          <span className="font-bold text-slate-800">Ví dụ cURL</span>
                          <button
                            type="button"
                            onClick={() => copyText(curlSnippet, 'curl')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            {copiedSnippet === 'curl' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                            <span>{copiedSnippet === 'curl' ? 'Đã copy' : 'Copy'}</span>
                          </button>
                        </div>
                        <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                          {curlSnippet}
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
                            onClick={() => copyText(manifestSnippet, 'manifest')}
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
                          <span className="font-bold text-slate-800">background.js</span>
                          <button
                            type="button"
                            onClick={() => copyText(backgroundSnippet, 'background')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            {copiedSnippet === 'background' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                            <span>{copiedSnippet === 'background' ? 'Đã copy' : 'Copy'}</span>
                          </button>
                        </div>
                        <pre className="p-3 bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                          {backgroundSnippet}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
