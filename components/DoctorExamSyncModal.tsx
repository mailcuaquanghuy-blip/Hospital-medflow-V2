import React, { useState, useEffect, useMemo, useRef } from 'react';
import { addDays, format, parseISO, startOfMonth, endOfMonth, isValid } from 'date-fns';
import {
  Stethoscope, X, RefreshCw, CheckCircle2, AlertTriangle, Code2, Copy, Check,
  CalendarRange, Loader2, ShieldCheck, Info, Save
} from 'lucide-react';
import { AttendanceRecord, Department, DoctorExamBlock, DoctorExamKind, Patient, Staff } from '../types';
import { DateInput } from './DateInput';
import { formatPatientDateDdMmYyyy } from '../utils/hisSyncUtils';
import { fetchSupabaseDoctorExamsByIds, saveSupabaseBatch } from '../utils/supabaseService';
import {
  DEFAULT_DOCTOR_EXAM_DURATIONS,
  DOCTOR_EXAM_EXTENSION_SNIPPET,
  DoctorExamBridgeStatus,
  DoctorExamSyncIncomingBatch,
  DoctorExamSyncPlan,
  DoctorExamSyncScope,
  buildDoctorExamCandidates,
  diffDoctorExamCandidates,
  extractLocalPartsFromDateTime,
  isValidIsoDateStr,
} from '../utils/doctorExamSyncUtils';
import { getDoctorExamKindLabel, getDoctorExamAttendanceConflict, timeStringToMinutes } from '../utils/timeUtils';
import { LogOut } from 'lucide-react';

interface DoctorExamSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  patients: Patient[];
  staff: Staff[];
  attendanceRecords?: AttendanceRecord[];
  currentDept: Department | null;
  activeDate: string;
  initialScope?: DoctorExamSyncScope;
  incomingBatch: DoctorExamSyncIncomingBatch | null;
  bridgeStatus?: DoctorExamBridgeStatus;
  onRequestReset?: () => void;
  onSyncCompleted?: () => void;
  onApplyPatientDischargeTimes?: (updates: Array<{ patientId: string; dischargeDateIso: string }>) => Promise<boolean>;
}

type PreviewFilter = 'ACTIONABLE' | 'ALL' | 'SKIPPED';

const KIND_BADGE_STYLE: Record<DoctorExamKind, string> = {
  ADMISSION: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  DAILY: 'bg-sky-100 text-sky-700 border-sky-200',
  HEAD_REVIEW: 'bg-violet-100 text-violet-700 border-violet-200',
  DISCHARGE: 'bg-rose-100 text-rose-700 border-rose-200',
  WEEKEND_SAT: 'bg-amber-50 text-amber-700 border-amber-300 border-dashed',
  WEEKEND_SUN: 'bg-orange-50 text-orange-700 border-orange-300 border-dashed',
};

const KIND_SHORT: Record<DoctorExamKind, string> = {
  ADMISSION: 'VV',
  DAILY: 'KB',
  HEAD_REVIEW: 'TK',
  DISCHARGE: 'RV',
  WEEKEND_SAT: 'T7',
  WEEKEND_SUN: 'CN',
};

export const DoctorExamSyncModal: React.FC<DoctorExamSyncModalProps> = ({
  isOpen,
  onClose,
  patients,
  staff,
  attendanceRecords = [],
  currentDept,
  activeDate,
  initialScope = 'TREATMENT',
  incomingBatch,
  bridgeStatus,
  onRequestReset,
  onSyncCompleted,
  onApplyPatientDischargeTimes,
}) => {
  const [syncScope, setSyncScope] = useState<DoctorExamSyncScope>(initialScope);
  const [fromDate, setFromDate] = useState<string>(activeDate);
  const [toDate, setToDate] = useState<string>(activeDate);
  const [dateError, setDateError] = useState<string | null>(null);
  const [hasRequested, setHasRequested] = useState(false);
  const [isWaitingTimedOut, setIsWaitingTimedOut] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [syncPlan, setSyncPlan] = useState<DoctorExamSyncPlan | null>(null);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('ACTIONABLE');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showBridgeGuide, setShowBridgeGuide] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [alsoUpdateDischargeTimes, setAlsoUpdateDischargeTimes] = useState(false);
  const lastAppliedBatchRef = useRef<number | null>(null);

  const isDischargeMode = syncScope === 'DISCHARGE';

  const patientById = useMemo(() => {
    const m = new Map<string, Patient>();
    patients.forEach(p => m.set(p.id, p));
    return m;
  }, [patients]);

  // Identify already-discharged patients whose ticked discharge time differs from the synced HIS RV exam time
  const dischargeTimeUpdates = useMemo(() => {
    if (!isDischargeMode || !syncPlan) return [] as Array<{ patientId: string; patientName: string; tickedLabel: string; hisLabel: string; dischargeDateIso: string }>;
    const seen = new Set<string>();
    const updates: Array<{ patientId: string; patientName: string; tickedLabel: string; hisLabel: string; dischargeDateIso: string }> = [];
    for (const r of syncPlan.results) {
      if (r.status === 'skipped' || !r.patientId || !r.startTime || !r.sourceDate) continue;
      if (seen.has(r.patientId)) continue;
      const pat = patientById.get(r.patientId);
      if (!pat || pat.status !== 'DISCHARGED') continue;
      const disParts = extractLocalPartsFromDateTime(pat.dischargeDate);
      const hisMin = timeStringToMinutes(r.startTime);
      if (disParts && disParts.minutes >= 0 && disParts.date === r.sourceDate && Math.abs(disParts.minutes - hisMin) <= 5) {
        continue;
      }
      const iso = new Date(`${r.sourceDate}T${r.startTime}:00`).toISOString();
      seen.add(r.patientId);
      updates.push({
        patientId: pat.id,
        patientName: pat.name,
        tickedLabel: disParts && disParts.minutes >= 0 ? `${formatPatientDateDdMmYyyy(disParts.date)} ${disParts.hhmm}` : 'Chưa rõ giờ',
        hisLabel: `${formatPatientDateDdMmYyyy(r.sourceDate)} ${r.startTime}`,
        dischargeDateIso: iso,
      });
    }
    return updates;
  }, [isDischargeMode, syncPlan, patientById]);

  // Sync scope when modal opens or when a NEW incoming batch explicitly specifies a scope
  useEffect(() => {
    if (!isOpen) return;
    if (incomingBatch && incomingBatch.receivedAt !== lastAppliedBatchRef.current) {
      lastAppliedBatchRef.current = incomingBatch.receivedAt;
      if (incomingBatch.syncScope === 'DISCHARGE' || incomingBatch.syncScope === 'TREATMENT') {
        setSyncScope(incomingBatch.syncScope);
      }
      return;
    }
    if (!incomingBatch && !hasRequested) {
      setSyncScope(initialScope);
    }
  }, [isOpen, initialScope, incomingBatch?.receivedAt, incomingBatch?.syncScope, hasRequested]);

  // Sync default dates whenever modal opens fresh
  useEffect(() => {
    if (!isOpen) return;
    if (incomingBatch?.fromDate && isValidIsoDateStr(incomingBatch.fromDate)) {
      setFromDate(incomingBatch.fromDate);
    } else if (!hasRequested) {
      setFromDate(activeDate);
    }
    if (incomingBatch?.toDate && isValidIsoDateStr(incomingBatch.toDate)) {
      setToDate(incomingBatch.toDate);
    } else if (!hasRequested) {
      setToDate(activeDate);
    }
  }, [isOpen, activeDate, incomingBatch?.fromDate, incomingBatch?.toDate]);

  // Reset local state when modal closes
  useEffect(() => {
    if (isOpen) return;
    lastAppliedBatchRef.current = null;
    setHasRequested(false);
    setIsWaitingTimedOut(false);
    setDateError(null);
    setAnalyzeError(null);
    setSyncPlan(null);
    setSaveSuccessMsg(null);
    setSaveError(null);
    setPreviewFilter('ACTIONABLE');
  }, [isOpen]);

  const handleSwitchScope = (nextScope: DoctorExamSyncScope) => {
    if (nextScope === syncScope) return;
    setSyncScope(nextScope);
    setHasRequested(false);
    setIsWaitingTimedOut(false);
    setDateError(null);
    setAnalyzeError(null);
    setSyncPlan(null);
    setSaveSuccessMsg(null);
    setSaveError(null);
    setPreviewFilter('ACTIONABLE');
    // Keep already-received incomingBatch so switching tabs immediately re-analyzes it (e.g. syncing skipped RV rows in 1 click)
    if (!incomingBatch) {
      onRequestReset?.();
    }
  };

  // Timeout notice if extension doesn't reply within 5s after user clicks sync
  useEffect(() => {
    if (!isOpen || !hasRequested || incomingBatch || bridgeStatus?.status === 'error') {
      setIsWaitingTimedOut(false);
      return;
    }
    const timer = setTimeout(() => {
      setIsWaitingTimedOut(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, [isOpen, hasRequested, incomingBatch, bridgeStatus?.status, bridgeStatus?.updatedAt]);

  // Compute diff preview automatically whenever incomingBatch arrives
  useEffect(() => {
    if (!isOpen || !incomingBatch || !Array.isArray(incomingBatch.exams)) {
      setSyncPlan(null);
      return;
    }
    let cancelled = false;
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setSaveSuccessMsg(null);
    setSaveError(null);

    const effFrom = incomingBatch.fromDate && isValidIsoDateStr(incomingBatch.fromDate)
      ? incomingBatch.fromDate
      : fromDate;
    const effTo = incomingBatch.toDate && isValidIsoDateStr(incomingBatch.toDate)
      ? incomingBatch.toDate
      : toDate;

    // Always analyze using the currently selected tab so users can switch to DISCHARGE to pick up skipped RV sheets
    const effScope: DoctorExamSyncScope = syncScope;

    (async () => {
      try {
        const { candidates, skippedResults, total } = await buildDoctorExamCandidates({
          rawExams: incomingBatch.exams,
          patients,
          staff,
          currentDept,
          fromDate: effFrom,
          toDate: effTo,
          syncScope: effScope,
          durations: DEFAULT_DOCTOR_EXAM_DURATIONS,
        });
        if (cancelled) return;

        const existingMap = await fetchSupabaseDoctorExamsByIds<DoctorExamBlock>(
          candidates.map(c => c.record.id)
        );
        if (cancelled) return;

        if (existingMap === null) {
          setAnalyzeError('Không thể đối chiếu dữ liệu giờ khám hiện có trên máy chủ. Vui lòng thử lại.');
        }

        const plan = diffDoctorExamCandidates(total, candidates, skippedResults, existingMap);
        setSyncPlan(plan);
        setPreviewFilter(plan.upserts.length > 0 ? 'ACTIONABLE' : (plan.skipped > 0 ? 'SKIPPED' : 'ALL'));
      } catch (err: any) {
        if (!cancelled) {
          setAnalyzeError(err?.message || 'Lỗi khi tính toán khung giờ khám bác sĩ.');
        }
      } finally {
        if (!cancelled) {
          setIsAnalyzing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, incomingBatch, patients, staff, currentDept?.id, syncScope]);

  const validateRange = (): string | null => {
    if (!fromDate || !isValidIsoDateStr(fromDate)) return 'Vui lòng chọn Từ ngày hợp lệ.';
    if (!toDate || !isValidIsoDateStr(toDate)) return 'Vui lòng chọn Đến ngày hợp lệ.';
    if (fromDate > toDate) return 'Từ ngày không được lớn hơn Đến ngày.';
    return null;
  };

  const applyQuickRange = (kind: 'ACTIVE' | 'LAST_7' | 'LAST_14' | 'MONTH') => {
    setDateError(null);
    const base = parseISO(activeDate);
    if (!isValid(base)) return;
    if (kind === 'ACTIVE') {
      setFromDate(activeDate);
      setToDate(activeDate);
    } else if (kind === 'LAST_7') {
      setFromDate(format(addDays(base, -6), 'yyyy-MM-dd'));
      setToDate(activeDate);
    } else if (kind === 'LAST_14') {
      setFromDate(format(addDays(base, -13), 'yyyy-MM-dd'));
      setToDate(activeDate);
    } else if (kind === 'MONTH') {
      setFromDate(format(startOfMonth(base), 'yyyy-MM-dd'));
      setToDate(format(endOfMonth(base), 'yyyy-MM-dd'));
    }
  };

  const handleRequestSync = () => {
    const err = validateRange();
    if (err) {
      setDateError(err);
      return;
    }
    setDateError(null);
    setSaveSuccessMsg(null);
    setSaveError(null);
    setAnalyzeError(null);
    setSyncPlan(null);
    setHasRequested(true);
    setIsWaitingTimedOut(false);
    onRequestReset?.();

    const payload = {
      type: 'MEDFLOW_REQUEST_DOCTOR_EXAMS_SYNC',
      requestId: `${isDischargeMode ? 'disexam' : 'docexam'}_${Date.now()}`,
      syncScope,
      deptId: currentDept?.id || '',
      deptName: currentDept?.name || '',
      fromDate,
      toDate,
      fromDateDisplay: formatPatientDateDdMmYyyy(fromDate),
      toDateDisplay: formatPatientDateDdMmYyyy(toDate),
      durations: DEFAULT_DOCTOR_EXAM_DURATIONS,
      source: 'MEDFLOW_BUTTON',
    };

    try {
      window.postMessage(payload, window.location.origin);
      window.dispatchEvent(new CustomEvent('medflow-request-doctor-exams-sync', { detail: payload }));
    } catch {
      // no-op
    }
  };

  const handleSavePlan = async () => {
    if (!syncPlan || syncPlan.upserts.length === 0 || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccessMsg(null);
    try {
      const ok = await saveSupabaseBatch('templates', syncPlan.upserts);
      if (!ok) {
        setSaveError('Lưu chưa hoàn tất. Một số phiếu giờ khám không lưu được lên cơ sở dữ liệu.');
        return;
      }
      let extraMsg = '';
      if (isDischargeMode && alsoUpdateDischargeTimes && dischargeTimeUpdates.length > 0 && onApplyPatientDischargeTimes) {
        const updatedOk = await onApplyPatientDischargeTimes(
          dischargeTimeUpdates.map(u => ({ patientId: u.patientId, dischargeDateIso: u.dischargeDateIso }))
        );
        if (updatedOk) {
          extraMsg = ` Đồng thời đã cập nhật giờ ra viện cho ${dischargeTimeUpdates.length} BN.`;
        }
      }
      const msg = `Đã lưu ${syncPlan.upserts.length} phiếu giờ khám BS (${syncPlan.created} mới, ${syncPlan.updated} cập nhật).${extraMsg}`;
      setSaveSuccessMsg(msg);
      try {
        window.postMessage({
          type: 'MEDFLOW_SYNC_DOCTOR_EXAMS_DONE',
          deptId: currentDept?.id || '',
          fromDate,
          toDate,
          created: syncPlan.created,
          updated: syncPlan.updated,
          unchanged: syncPlan.unchanged,
          skipped: syncPlan.skipped,
        }, window.location.origin);
      } catch {
        // no-op
      }
      onSyncCompleted?.();
    } catch (err: any) {
      setSaveError(err?.message || 'Có lỗi khi lưu giờ khám bác sĩ.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyDischargeTimesOnly = async () => {
    if (dischargeTimeUpdates.length === 0 || !onApplyPatientDischargeTimes || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const ok = await onApplyPatientDischargeTimes(
        dischargeTimeUpdates.map(u => ({ patientId: u.patientId, dischargeDateIso: u.dischargeDateIso }))
      );
      if (ok) {
        setSaveSuccessMsg(`Đã cập nhật giờ ra viện cho ${dischargeTimeUpdates.length} BN theo giờ RV trên HIS.`);
      } else {
        setSaveError('Không thể cập nhật giờ ra viện cho bệnh nhân.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(DOCTOR_EXAM_EXTENSION_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const filteredRows = useMemo(() => {
    if (!syncPlan) return [];
    if (previewFilter === 'ACTIONABLE') {
      return syncPlan.results.filter(r => r.status === 'created' || r.status === 'updated');
    }
    if (previewFilter === 'SKIPPED') {
      return syncPlan.results.filter(r => r.status === 'skipped');
    }
    return syncPlan.results;
  }, [syncPlan, previewFilter]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[220] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className={`px-6 py-4 text-white flex items-center justify-between shrink-0 transition-colors ${
          isDischargeMode
            ? 'bg-gradient-to-r from-rose-600 to-pink-600'
            : 'bg-gradient-to-r from-emerald-600 to-teal-600'
        }`}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              {isDischargeMode ? <LogOut size={20} /> : <Stethoscope size={21} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-black text-base tracking-tight uppercase">
                  {isDischargeMode ? 'Đồng bộ giờ kết thúc / ra viện (RV)' : 'Đồng bộ giờ khám bác sĩ (HIS)'}
                </h3>
                {currentDept && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/20 text-[11px] font-bold">
                    {currentDept.name}
                  </span>
                )}
              </div>
              <p className="text-white/90 text-xs mt-0.5">
                {isDischargeMode
                  ? 'Dành riêng cho tab Bệnh nhân kết thúc trên VNPT-HIS — không ghi đè dữ liệu giờ khám điều trị đã lưu.'
                  : 'Chọn khoảng ngày để Extension gửi phiếu điều trị lên MedFlow tính giờ tránh bác sĩ (tách riêng với giờ kết thúc).'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* Mode Switcher: TREATMENT vs DISCHARGE */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => handleSwitchScope('TREATMENT')}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                !isDischargeMode
                  ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Stethoscope size={15} className={!isDischargeMode ? 'text-emerald-600' : 'text-slate-400'} />
              <span>Giờ khám điều trị (VV, KB, TK, :01/:02)</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchScope('DISCHARGE')}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                isDischargeMode
                  ? 'bg-white text-rose-700 shadow-xs border border-rose-200'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <LogOut size={15} className={isDischargeMode ? 'text-rose-600' : 'text-slate-400'} />
              <span>Giờ kết thúc / Ra viện (RV)</span>
            </button>
          </div>

          {isDischargeMode && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <Info size={15} className="shrink-0 mt-0.5 text-rose-600" />
              <span>
                Hãy chuyển tab trên VNPT-HIS sang <strong>Bệnh nhân kết thúc</strong> trước khi bấm đồng bộ.
                Dữ liệu giờ khám điều trị (<strong>VV, KB, TK, :01/:02</strong>) đã lưu sẽ được giữ nguyên.
              </span>
            </div>
          )}
          {/* Date Range Picker */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700">
                <CalendarRange size={15} className="text-emerald-600" />
                <span>Chọn khoảng ngày đồng bộ</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => applyQuickRange('ACTIVE')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  Ngày đang xem
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickRange('LAST_7')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  7 ngày
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickRange('LAST_14')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  14 ngày
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickRange('MONTH')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  Tháng này
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] gap-3 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Từ ngày</label>
                <DateInput
                  value={fromDate}
                  onChange={(val) => {
                    setFromDate(val);
                    setDateError(null);
                  }}
                  showWeekday
                  size="sm"
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Đến ngày</label>
                <DateInput
                  value={toDate}
                  onChange={(val) => {
                    setToDate(val);
                    setDateError(null);
                  }}
                  showWeekday
                  size="sm"
                  className="w-full"
                />
              </div>
              <button
                type="button"
                onClick={handleRequestSync}
                disabled={isAnalyzing || isSaving}
                className={`flex items-center justify-center gap-2 px-5 h-[36px] rounded-xl text-white text-xs font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
                  isDischargeMode
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                <RefreshCw size={14} className={hasRequested && !incomingBatch && bridgeStatus?.status !== 'error' ? 'animate-spin' : ''} />
                <span>
                  {incomingBatch
                    ? 'Gửi lại yêu cầu'
                    : (isDischargeMode ? 'Đồng bộ giờ kết thúc' : 'Đồng bộ giờ khám')}
                </span>
              </button>
            </div>

            {dateError && (
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-600">
                <AlertTriangle size={14} />
                <span>{dateError}</span>
              </div>
            )}

            {/* Active Rules Summary */}
            <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-bold text-slate-500 mr-1 flex items-center gap-1">
                <ShieldCheck size={13} className={isDischargeMode ? 'text-rose-600' : 'text-emerald-600'} />
                Quy tắc tính giờ:
              </span>
              {!isDischargeMode ? (
                <>
                  <span className={`px-2 py-0.5 rounded-md border font-bold ${KIND_BADGE_STYLE.ADMISSION}`}>
                    VV: {DEFAULT_DOCTOR_EXAM_DURATIONS.admissionMinutes}p (chặn đầu ngày)
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border font-bold ${KIND_BADGE_STYLE.DAILY}`}>
                    KB: {DEFAULT_DOCTOR_EXAM_DURATIONS.dailyMinutes}p (chặn đầu ngày)
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border font-bold ${KIND_BADGE_STYLE.HEAD_REVIEW}`}>
                    TK: {DEFAULT_DOCTOR_EXAM_DURATIONS.headReviewMinutes}p
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border font-bold ${KIND_BADGE_STYLE.WEEKEND_SAT}`}>
                    :01 / :02 cuối tuần (chỉ biểu thị)
                  </span>
                </>
              ) : (
                <span className={`px-2 py-0.5 rounded-md border font-bold ${KIND_BADGE_STYLE.DISCHARGE}`}>
                  RV (khám ra viện / kết thúc): {DEFAULT_DOCTOR_EXAM_DURATIONS.dischargeMinutes}p — tránh giờ BS ra viện
                </span>
              )}
            </div>
          </div>

          {/* Bridge Status Feedback */}
          {bridgeStatus?.status === 'error' && !incomingBatch && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Không thể nhận dữ liệu từ Extension</div>
                <div className="mt-0.5 text-rose-600">{bridgeStatus.message}</div>
              </div>
            </div>
          )}

          {hasRequested && !incomingBatch && bridgeStatus?.status !== 'error' && (
            <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-sky-800 text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <Loader2 size={15} className="animate-spin text-sky-600" />
                <span>
                  {bridgeStatus?.message ||
                    `Đang chờ Extension gửi phiếu điều trị từ ${formatPatientDateDdMmYyyy(fromDate)} đến ${formatPatientDateDdMmYyyy(toDate)}...`}
                </span>
              </div>
              {isWaitingTimedOut && (
                <div className="pt-2 border-t border-sky-200/80 flex flex-wrap items-center justify-between gap-2 text-amber-800">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Info size={14} className="text-amber-600 shrink-0" />
                    Chưa nhận phản hồi từ Extension. Hãy kiểm tra tab VNPT-HIS và đoạn mã lắng nghe trong Extension.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowBridgeGuide(true)}
                    className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[11px] cursor-pointer transition-colors"
                  >
                    Xem mã gắn vào Extension
                  </button>
                </div>
              )}
            </div>
          )}

          {isAnalyzing && (
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center gap-2.5 text-xs font-bold text-slate-600">
              <Loader2 size={16} className="animate-spin text-emerald-600" />
              <span>MedFlow đang phân loại và tính toán khung giờ tránh bác sĩ...</span>
            </div>
          )}

          {analyzeError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span>{analyzeError}</span>
            </div>
          )}

          {saveSuccessMsg && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}

          {saveError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          {/* Sync Preview Result */}
          {syncPlan && !isAnalyzing && (
            <div className="space-y-3">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Tổng nhận</div>
                  <div className="text-lg font-black text-slate-800 leading-tight">{syncPlan.total}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-emerald-600">Mới</div>
                  <div className="text-lg font-black text-emerald-700 leading-tight">{syncPlan.created}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-sky-600">Cập nhật</div>
                  <div className="text-lg font-black text-sky-700 leading-tight">{syncPlan.updated}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Không đổi</div>
                  <div className="text-lg font-black text-slate-600 leading-tight">{syncPlan.unchanged}</div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-bold uppercase text-amber-600">Bỏ qua</div>
                  <div className="text-lg font-black text-amber-700 leading-tight">{syncPlan.skipped}</div>
                </div>
              </div>

              {(() => {
                const attendanceErrorCount = syncPlan.results.filter(
                  r => r.record && Boolean(getDoctorExamAttendanceConflict(r.record, attendanceRecords, staff))
                ).length;
                if (attendanceErrorCount === 0) return null;
                return (
                  <div className="px-3.5 py-2.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-center gap-2 font-bold">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span>
                      Phát hiện <strong>{attendanceErrorCount}</strong> phiếu bác sĩ khám trùng ngày/buổi nghỉ (đã loại trừ phiếu cuối tuần đuôi :01/:02). Vui lòng kiểm tra trước khi lưu.
                    </span>
                  </div>
                );
              })()}

              {!isDischargeMode && (() => {
                const skippedRvCount = syncPlan.results.filter(
                  r => r.status === 'skipped' && r.reason && r.reason.includes('Phiếu ra viện (RV)')
                ).length;
                if (skippedRvCount === 0) return null;
                return (
                  <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 font-bold">
                      <LogOut size={15} className="text-rose-600 shrink-0" />
                      <span>
                        Phát hiện <strong>{skippedRvCount}</strong> phiếu ra viện (RV) trong dữ liệu vừa nhận đang tạm bỏ qua ở tab Điều trị.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSwitchScope('DISCHARGE')}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black uppercase tracking-wide shadow-2xs transition-all cursor-pointer active:scale-95 whitespace-nowrap"
                    >
                      Chuyển sang đồng bộ RV
                    </button>
                  </div>
                );
              })()}

              {/* Kind Breakdown + Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  {(['ADMISSION', 'DAILY', 'HEAD_REVIEW', 'DISCHARGE', 'WEEKEND_SAT', 'WEEKEND_SUN'] as DoctorExamKind[]).map(kind => (
                    syncPlan.byKind[kind] > 0 && (
                      <span key={kind} className={`px-2 py-0.5 rounded-md border font-bold ${KIND_BADGE_STYLE[kind]}`}>
                        {KIND_SHORT[kind]}: {syncPlan.byKind[kind]}
                      </span>
                    )
                  ))}
                </div>
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('ACTIONABLE')}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                      previewFilter === 'ACTIONABLE' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600 hover:text-slate-800'
                    }`}
                  >
                    Cần lưu ({syncPlan.upserts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('ALL')}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                      previewFilter === 'ALL' ? 'bg-white text-slate-800 shadow-2xs' : 'text-slate-600 hover:text-slate-800'
                    }`}
                  >
                    Tất cả ({syncPlan.results.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('SKIPPED')}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                      previewFilter === 'SKIPPED' ? 'bg-white text-amber-700 shadow-2xs' : 'text-slate-600 hover:text-slate-800'
                    }`}
                  >
                    Bỏ qua ({syncPlan.skipped})
                  </button>
                </div>
              </div>

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-black">Ngày áp dụng</th>
                        <th className="px-3 py-2 font-black">Loại</th>
                        <th className="px-3 py-2 font-black">Giờ / Tránh</th>
                        <th className="px-3 py-2 font-black">Bệnh nhân</th>
                        <th className="px-3 py-2 font-black">Bác sĩ</th>
                        <th className="px-3 py-2 font-black">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-400 font-medium">
                            Không có dòng nào trong mục lọc này.
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((row) => {
                          const rowAttError = row.record
                            ? getDoctorExamAttendanceConflict(row.record, attendanceRecords, staff)
                            : null;
                          return (
                          <tr
                            key={`${row.index}_${row.id || 'skip'}`}
                            className={rowAttError ? 'bg-rose-50/70 hover:bg-rose-50' : 'hover:bg-slate-50/80'}
                          >
                            <td className="px-3 py-2 whitespace-nowrap font-semibold text-slate-700">
                              {row.date ? formatPatientDateDdMmYyyy(row.date) : (row.sourceDate ? formatPatientDateDdMmYyyy(row.sourceDate) : '—')}
                              {row.sourceDate && row.date && row.sourceDate !== row.date && (
                                <div className="text-[10px] text-amber-600 font-medium">
                                  Gốc: {formatPatientDateDdMmYyyy(row.sourceDate)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {row.examKind ? (
                                <span
                                  className={`inline-flex px-1.5 py-0.5 rounded-md border text-[10px] font-black ${KIND_BADGE_STYLE[row.examKind]}`}
                                  title={getDoctorExamKindLabel(row.examKind)}
                                >
                                  {KIND_SHORT[row.examKind]}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {row.startTime && row.endTime ? (
                                <div>
                                  <span className="font-bold text-slate-800">{row.sourceTime || row.startTime}</span>
                                  {row.isBusyBlocking ? (
                                    <span className="ml-1.5 text-[10px] text-slate-500">
                                      (tránh {row.startTime}–{row.endTime})
                                    </span>
                                  ) : (
                                    <span className="ml-1.5 text-[10px] text-amber-600 font-medium">
                                      (không chặn)
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 max-w-[180px] font-medium text-slate-700" title={row.patientName}>
                              <div className="truncate">{row.patientName || '—'}</div>
                              {isDischargeMode && row.status !== 'skipped' && row.patientId && (() => {
                                const pat = patientById.get(row.patientId);
                                if (!pat) return null;
                                if (pat.status !== 'DISCHARGED') {
                                  return <div className="text-[10px] font-semibold text-slate-400">Chưa tích ra viện</div>;
                                }
                                const disParts = extractLocalPartsFromDateTime(pat.dischargeDate);
                                const hisMin = row.startTime ? timeStringToMinutes(row.startTime) : -1;
                                const isMatch = disParts && disParts.minutes >= 0 && disParts.date === row.sourceDate && Math.abs(disParts.minutes - hisMin) <= 5;
                                if (isMatch) {
                                  return <div className="text-[10px] font-bold text-emerald-600">Khớp giờ RV đã tích</div>;
                                }
                                return (
                                  <div className="text-[10px] font-bold text-amber-700">
                                    Đã tích {disParts?.hhmm || '--:--'} → HIS {row.startTime}
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="px-3 py-2 max-w-[150px] truncate text-slate-600" title={row.staffName}>
                              {row.staffName || '—'}
                            </td>
                            <td className="px-3 py-2">
                              <div className="space-y-0.5">
                                {row.status === 'created' && (
                                  <span className="inline-flex px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 text-[10px] font-black">
                                    Mới
                                  </span>
                                )}
                                {row.status === 'updated' && (
                                  <span className="inline-flex px-2 py-0.5 rounded-md bg-sky-100 text-sky-700 text-[10px] font-black">
                                    Cập nhật
                                  </span>
                                )}
                                {row.status === 'unchanged' && (
                                  <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-bold">
                                    Không đổi
                                  </span>
                                )}
                                {row.status === 'skipped' && (
                                  <>
                                    <span className="inline-flex px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black">
                                      Bỏ qua
                                    </span>
                                    {row.reason && (
                                      <div className="text-[10px] text-amber-700 leading-tight max-w-[220px]">
                                        {row.reason}
                                      </div>
                                    )}
                                  </>
                                )}
                                {rowAttError && (
                                  <div className="flex items-start gap-1 text-[10px] font-bold text-rose-700 leading-tight max-w-[220px]">
                                    <AlertTriangle size={11} className="shrink-0 mt-0.5" />
                                    <span>Lỗi: {rowAttError}</span>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Collapsible Extension Integration Guide */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowBridgeGuide(v => !v)}
              className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-2">
                <Code2 size={15} className="text-slate-500" />
                Mã lắng nghe gắn vào Chrome Extension (MEDFLOW_REQUEST_DOCTOR_EXAMS_SYNC)
              </span>
              <span className="text-[11px] text-emerald-700">{showBridgeGuide ? 'Ẩn' : 'Xem mã'}</span>
            </button>
            {showBridgeGuide && (
              <div className="p-3 bg-slate-900 text-slate-100 relative">
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="absolute top-2.5 right-2.5 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-[11px] font-bold text-white cursor-pointer transition-colors"
                >
                  {copiedSnippet ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  <span>{copiedSnippet ? 'Đã sao chép' : 'Sao chép'}</span>
                </button>
                <pre className="text-[11px] leading-relaxed overflow-x-auto pr-24 font-mono">
                  {DOCTOR_EXAM_EXTENSION_SNIPPET}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-500 font-medium flex flex-col gap-1">
            {isDischargeMode && dischargeTimeUpdates.length > 0 && onApplyPatientDischargeTimes && syncPlan && syncPlan.upserts.length > 0 && !saveSuccessMsg ? (
              <label className="inline-flex items-center gap-2 text-xs font-bold text-rose-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={alsoUpdateDischargeTimes}
                  onChange={e => setAlsoUpdateDischargeTimes(e.target.checked)}
                  className="rounded border-rose-300 text-rose-600 focus:ring-rose-400"
                />
                <span>
                  Cập nhật luôn giờ ra viện cho {dischargeTimeUpdates.length} BN lệch giờ theo giờ RV HIS
                </span>
              </label>
            ) : (
              <span>Lưu riêng khối giờ khám BS (`sys_docexam_*`), không tự ý sửa dữ liệu BN đang có.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
            >
              Đóng
            </button>
            {isDischargeMode && syncPlan && syncPlan.upserts.length === 0 && dischargeTimeUpdates.length > 0 && onApplyPatientDischargeTimes && !saveSuccessMsg && (
              <button
                type="button"
                onClick={handleApplyDischargeTimesOnly}
                disabled={isSaving || isAnalyzing}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider shadow-sm cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>Cập nhật giờ RV ({dischargeTimeUpdates.length} BN)</span>
              </button>
            )}
            {syncPlan && syncPlan.upserts.length > 0 && !saveSuccessMsg && (
              <button
                type="button"
                onClick={handleSavePlan}
                disabled={isSaving || isAnalyzing}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider shadow-sm cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>Lưu {syncPlan.upserts.length} phiếu giờ khám</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
