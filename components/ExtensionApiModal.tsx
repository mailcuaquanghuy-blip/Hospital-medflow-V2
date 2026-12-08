import React, { useEffect, useMemo, useState } from 'react';
import { UserAccount, UserRole } from '../types';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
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

interface AdminKeyStatus {
  isConfigured: boolean;
  mode: 'env' | 'managed' | 'unconfigured';
  envOverrideActive: boolean;
  keyPrefix: string | null;
  createdAt: string | null;
  createdBy: string | null;
}

export const ExtensionApiModal: React.FC<ExtensionApiModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeDate,
  currentDeptId,
}) => {
  const [statusLoading, setStatusLoading] = useState(false);
  const [keyStatus, setKeyStatus] = useState<AdminKeyStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [adminUsername, setAdminUsername] = useState(currentUser?.username || 'admin');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [keyActionLoading, setKeyActionLoading] = useState(false);
  const [keyActionError, setKeyActionError] = useState<string | null>(null);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [testApiKey, setTestApiKey] = useState('');
  const [testDate, setTestDate] = useState(activeDate || '');
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    health: any;
    sampleProcedures: any;
  } | null>(null);

  const [activeDocTab, setActiveDocTab] = useState<'endpoints' | 'extension' | 'tester'>('endpoints');
  const [copiedSnippet, setCopiedSnippet] = useState<'manifest' | 'background' | 'curl' | null>(null);

  const isAdmin = currentUser?.role === UserRole.ADMIN;
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-medflow-url';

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
      return 'Máy chủ API (/api/ext) chưa phản hồi (HTTP 404). Vui lòng deploy lại ứng dụng sau khi cập nhật cấu hình Vercel/Server.';
    }
    if (res.status >= 500) {
      return `Lỗi máy chủ API (HTTP ${res.status}).`;
    }
    return fallback;
  };

  const loadStatus = async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/ext/admin/status', { method: 'GET' });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok) {
        setStatusError(formatApiFailure(res, data, 'Không thể kiểm tra trạng thái API.'));
      } else {
        setKeyStatus({
          isConfigured: Boolean(data.isConfigured),
          mode: data.mode,
          envOverrideActive: Boolean(data.envOverrideActive),
          keyPrefix: data.keyPrefix || null,
          createdAt: data.createdAt || null,
          createdBy: data.createdBy || null,
        });
      }
    } catch {
      setStatusError('Không thể kết nối máy chủ API.');
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setAdminUsername(currentUser?.username || 'admin');
    setAdminPassword('');
    setKeyActionError(null);
    setTestDate(activeDate || '');
    loadStatus();
  }, [isOpen, currentUser?.username, activeDate]);

  const handleRotateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setKeyActionLoading(true);
    setKeyActionError(null);
    try {
      const res = await fetch('/api/ext/admin/key/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: adminUsername,
          password: adminPassword,
        }),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok || !data?.apiKey) {
        setKeyActionError(formatApiFailure(res, data, 'Không thể tạo API Key mới.'));
      } else {
        setGeneratedKey(data.apiKey);
        setTestApiKey(data.apiKey);
        setAdminPassword('');
        await loadStatus();
      }
    } catch {
      setKeyActionError('Lỗi kết nối khi tạo API Key.');
    } finally {
      setKeyActionLoading(false);
    }
  };

  const handleRevokeKey = async () => {
    if (!isAdmin) return;
    if (!adminPassword.trim()) {
      setKeyActionError('Vui lòng nhập mật khẩu Quản trị viên để xác nhận thu hồi API Key.');
      return;
    }
    setKeyActionLoading(true);
    setKeyActionError(null);
    try {
      const res = await fetch('/api/ext/admin/key/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: adminUsername,
          password: adminPassword,
        }),
      });
      const data = await readJsonSafely(res);
      if (!res.ok || !data?.ok) {
        setKeyActionError(formatApiFailure(res, data, 'Không thể thu hồi API Key.'));
      } else {
        setGeneratedKey(null);
        setTestApiKey('');
        setAdminPassword('');
        await loadStatus();
      }
    } catch {
      setKeyActionError('Lỗi kết nối khi thu hồi API Key.');
    } finally {
      setKeyActionLoading(false);
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyToUse = testApiKey.trim();
    if (!keyToUse) {
      setTestError('Vui lòng nhập API Key để kiểm tra.');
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

  const copyText = async (text: string, tag: 'manifest' | 'background' | 'curl') => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedSnippet(tag);
      setTimeout(() => setCopiedSnippet(null), 2000);
    } catch {}
  };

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
    () => `const MEDFLOW_API_BASE = "${originUrl}/api/ext";

// Lưu API key an toàn vào chrome.storage.local từ popup cài đặt của Extension:
// await chrome.storage.local.set({ medflowApiKey: "mf_ext_..." });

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

// 1. Lấy toàn bộ thủ thuật của 1 ngày (hoặc bỏ date để quét hết các trang)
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
}

// Ví dụ: Lấy thủ thuật ngày 2026-12-07 của Khoa Lão
// const items = await getAllMedflowProcedures({ date: "2026-12-07", deptId: "dept_lao" });
// Ví dụ: Lấy toàn bộ biến động lịch trong ngày
// const changes = await fetchMedflowEndpoint("/procedures/changes", { date: "2026-12-07" });`,
    [originUrl]
  );

  const curlSnippet = useMemo(
    () =>
      `curl -H "X-API-Key: <API_KEY_CUA_BAN>" "${originUrl}/api/ext/procedures?date=${
        activeDate || '2026-12-07'
      }&limit=200"`,
    [originUrl, activeDate]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Webhook size={20} />
            </div>
            <div>
              <h2 className="text-base font-black uppercase tracking-tight">
                API Đọc Dữ Liệu Thủ Thuật cho Extension
              </h2>
              <p className="text-xs text-slate-300">
                Chỉ đọc (Read-only) · Base URL:{' '}
                <span className="font-mono text-sky-300">{originUrl}/api/ext</span>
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
        <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-thin">
          {/* API Key Status & Admin Management */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <KeyRound size={18} className="text-sky-600 shrink-0" />
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Xác thực API Key phía Máy chủ
                  </h3>
                  <p className="text-xs text-slate-500">
                    Mọi yêu cầu từ Chrome Extension bắt buộc gửi kèm header{' '}
                    <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-700">
                      X-API-Key
                    </span>{' '}
                    hoặc{' '}
                    <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-700">
                      Authorization: Bearer
                    </span>
                    .
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadStatus}
                disabled={statusLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:border-sky-300 rounded-xl text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={statusLoading ? 'animate-spin' : ''} />
                <span>Làm mới</span>
              </button>
            </div>

            {statusError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{statusError}</span>
              </div>
            )}

            {keyStatus && (
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl font-bold border ${
                    keyStatus.isConfigured
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <ShieldCheck size={14} />
                  {keyStatus.mode === 'env'
                    ? 'Đang dùng biến môi trường MEDFLOW_EXTENSION_API_KEY'
                    : keyStatus.mode === 'managed'
                      ? 'Đã kích hoạt API Key quản trị'
                      : 'Chưa cấu hình API Key'}
                </span>
                {keyStatus.keyPrefix && (
                  <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-xl font-mono text-slate-700">
                    Key: {keyStatus.keyPrefix}
                  </span>
                )}
                {keyStatus.createdAt && (
                  <span className="text-slate-500">
                    Cấp lúc {new Date(keyStatus.createdAt).toLocaleString('vi-VN')}
                    {keyStatus.createdBy ? ` bởi @${keyStatus.createdBy}` : ''}
                  </span>
                )}
              </div>
            )}

            {generatedKey && (
              <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-black text-emerald-800 uppercase tracking-wide">
                    API Key mới (chỉ hiển thị một lần — hãy sao chép và lưu vào Extension)
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard?.writeText(generatedKey);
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
                <div className="p-2.5 bg-white border border-emerald-200 rounded-xl font-mono text-xs text-slate-900 break-all select-all">
                  {generatedKey}
                </div>
              </div>
            )}

            {isAdmin ? (
              keyStatus?.envOverrideActive ? (
                <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-xl p-3">
                  Hệ thống đang ưu tiên biến môi trường <span className="font-mono font-bold">MEDFLOW_EXTENSION_API_KEY</span> trong phần cấu hình Secrets. Để đổi key, vui lòng cập nhật biến này trong Secrets của ứng dụng.
                </p>
              ) : (
                <form onSubmit={handleRotateKey} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <p className="text-xs font-bold text-slate-700">
                    Tạo mới / Xoay vòng API Key (Xác minh mật khẩu Quản trị viên)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                        Tài khoản Admin
                      </label>
                      <input
                        type="text"
                        required
                        value={adminUsername}
                        onChange={e => setAdminUsername(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                        Mật khẩu Admin
                      </label>
                      <div className="relative">
                        <input
                          type={showAdminPassword ? 'text' : 'password'}
                          required
                          placeholder="Nhập mật khẩu Admin..."
                          value={adminPassword}
                          onChange={e => setAdminPassword(e.target.value)}
                          className="w-full px-3 py-2 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword(prev => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showAdminPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </div>
                    </div>
                  </div>
                  {keyActionError && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                      <AlertCircle size={14} className="shrink-0" />
                      <span>{keyActionError}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={keyActionLoading}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {keyActionLoading ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                      <span>{keyStatus?.isConfigured ? 'Đổi API Key mới' : 'Tạo API Key'}</span>
                    </button>
                    {keyStatus?.mode === 'managed' && (
                      <button
                        type="button"
                        disabled={keyActionLoading}
                        onClick={handleRevokeKey}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 size={14} />
                        <span>Thu hồi Key</span>
                      </button>
                    )}
                    <span className="text-[11px] text-slate-500">
                      Chỉ bản băm (hash) được lưu trên máy chủ; không ảnh hưởng dữ liệu bệnh nhân hay thủ thuật.
                    </span>
                  </div>
                </form>
              )
            ) : (
              <p className="text-xs text-slate-500">
                Chỉ tài khoản Quản trị viên (Admin) mới có quyền tạo hoặc thu hồi API Key. Bạn có thể xem tài liệu API và kiểm tra key bên dưới.
              </p>
            )}
          </div>

          {/* Sub-tabs */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
            {[
              { id: 'endpoints', label: 'Danh sách Endpoints & Tham số' },
              { id: 'extension', label: 'Mã mẫu Chrome Extension' },
              { id: 'tester', label: 'Kiểm tra trực tiếp API' },
            ].map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveDocTab(t.id as any)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeDocTab === t.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeDocTab === 'endpoints' && (
            <div className="space-y-4 text-xs text-slate-700">
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold mr-2">
                      GET
                    </span>
                    <span className="font-mono font-bold text-slate-900">/api/ext/procedures</span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">
                    Trả toàn bộ thông tin thủ thuật đã ghép đầy đủ BN, nhân sự, máy, phân loại
                  </span>
                </div>
                <div className="p-4 space-y-2.5">
                  <p className="text-slate-600">
                    Hỗ trợ truy vấn tất cả thủ thuật (phân trang) hoặc lọc theo ngày / khoảng ngày / khoa / bệnh nhân / loại thủ thuật:
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[11px]">
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>date</strong>=YYYY-MM-DD — Lọc đúng ngày thực hiện
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>startDate / endDate</strong>=YYYY-MM-DD — Lọc theo khoảng ngày
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>deptId</strong>=dept_lao — Lọc theo khoa (giống Timeline Khoa)
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>category</strong>=Lâm sàng | Hành chính | Cận lâm sàng | Khác
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>patientCode</strong>=... hoặc <strong>patientId</strong>=...
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>staffId</strong>=..., <strong>machineCode</strong>=L32, <strong>search</strong>=...
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>includeDeleted</strong>=false|true — Có gồm lịch đã xóa mềm không
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                      <strong>page</strong>=1 &amp; <strong>limit</strong>=500 (tối đa 2000/trang)
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Mỗi phần tử trả về đầy đủ: <span className="font-mono">appointmentId, executionDate, executionDateDisplay, startTime, endTime, durationMinutes, procedureId, procedureName, procedureCategory, isAdministrative, isClinical, deptId, deptName, performingDeptId, performingDeptName, patientId, patientCode, patientName, patientGender, patientDob, patientAge, bedNumber, roomNumber, bedType, insuranceLevel, patientStatus, dischargeDate, machineCode, rawMachineId, mainStaffName, mainStaffRole, assistant1Name, assistant2Name, notes, status</span>.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-4 border border-slate-200 rounded-2xl space-y-1.5">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold mr-2">
                      GET
                    </span>
                    <span className="font-mono font-bold text-slate-900">/api/ext/procedures/changes</span>
                  </div>
                  <p className="text-slate-600">
                    So sánh lịch hiện tại với mốc đã lưu theo <span className="font-mono">?date=YYYY-MM-DD&amp;deptId=...</span> (trả về <span className="font-mono">NEW / MODIFIED / DELETED</span>).
                  </p>
                </div>

                <div className="p-4 border border-slate-200 rounded-2xl space-y-1.5">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold mr-2">
                      GET
                    </span>
                    <span className="font-mono font-bold text-slate-900">/api/ext/meta</span>
                  </div>
                  <p className="text-slate-600">
                    Trả danh mục toàn bộ khoa (<span className="font-mono">departments</span>), danh mục thủ thuật (<span className="font-mono">procedures</span>) kèm phân loại, và danh sách nhân sự (<span className="font-mono">staff</span>).
                  </p>
                </div>

                <div className="p-4 border border-slate-200 rounded-2xl space-y-1.5">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold mr-2">
                      GET
                    </span>
                    <span className="font-mono font-bold text-slate-900">/api/ext/patients</span>
                  </div>
                  <p className="text-slate-600">
                    Trả danh sách bệnh nhân phân trang (<span className="font-mono">?deptId=&amp;status=&amp;search=&amp;page=&amp;limit=</span>).
                  </p>
                </div>

                <div className="p-4 border border-slate-200 rounded-2xl space-y-1.5">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold mr-2">
                      GET
                    </span>
                    <span className="font-mono font-bold text-slate-900">/api/ext/health</span>
                  </div>
                  <p className="text-slate-600">
                    Kiểm tra API Key hợp lệ và xem tổng số bản ghi hiện có trên hệ thống.
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-800">Ví dụ kiểm tra nhanh bằng cURL</span>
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
            <div className="space-y-4 text-xs">
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-800">manifest.json (Manifest V3)</span>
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
                  <span className="font-bold text-slate-800">background.js (Gọi API lấy toàn bộ thủ thuật)</span>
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

          {activeDocTab === 'tester' && (
            <div className="space-y-4">
              <form onSubmit={handleRunTest} className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                      X-API-Key dùng để kiểm tra
                    </label>
                    <input
                      type="password"
                      placeholder="Dán API Key (ví dụ: mf_ext_...)"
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
                      Đang lọc thử kèm khoa <span className="font-mono font-bold">{currentDeptId}</span>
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
                      <div className="text-[10px] font-black text-indigo-700 uppercase">Kết quả khớp lọc</div>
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
                  <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-2xl font-mono text-[11px] max-h-72 overflow-auto">
                    {JSON.stringify(testResult.sampleProcedures, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
