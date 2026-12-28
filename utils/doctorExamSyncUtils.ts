import { DoctorExamBlock, DoctorExamKind, Patient, Staff, Department } from '../types';
import { normalizeText } from './hisSyncUtils';
import { timeStringToMinutes } from './timeUtils';

export interface IncomingDoctorExamItem {
  hisRecordId?: string | null;
  recordId?: string | null;
  soPhieu?: string | null;
  patientId?: string | null;
  patientCode?: string | null;
  patientName?: string | null;
  yob?: string | number | null;
  staffId?: string | null;
  doctorName?: string | null;
  createdBy?: string | null;
  staffName?: string | null;
  sourceDate?: string | null;
  recordDate?: string | null;
  date?: string | null;
  sourceTime?: string | null;
  recordTime?: string | null;
  time?: string | null;
  recordDateTime?: string | null;
  dateTime?: string | null;
  examKind?: string | null;
  isAdmission?: boolean;
  isDischarge?: boolean;
  isHeadReview?: boolean;
  note?: string | null;
  orderText?: string | null;
  yLenh?: string | null;
}

export interface DoctorExamSyncDurations {
  admissionMinutes: number;
  dailyMinutes: number;
  dischargeMinutes: number;
  headReviewMinutes: number;
}

export const DEFAULT_DOCTOR_EXAM_DURATIONS: DoctorExamSyncDurations = {
  admissionMinutes: 3,
  dailyMinutes: 5,
  dischargeMinutes: 2,
  headReviewMinutes: 1,
};

export type DoctorExamSyncScope = 'TREATMENT' | 'DISCHARGE';

export interface DoctorExamSyncIncomingBatch {
  exams: IncomingDoctorExamItem[];
  syncScope?: DoctorExamSyncScope;
  fromDate?: string;
  toDate?: string;
  deptId?: string;
  deptName?: string;
  requestId?: string;
  receivedAt: number;
}

export interface DoctorExamBridgeStatus {
  status: 'idle' | 'requesting' | 'progress' | 'error' | 'received';
  message?: string;
  extensionDetected?: boolean;
  updatedAt?: number;
}

export type DoctorExamSyncItemStatus = 'created' | 'updated' | 'unchanged' | 'skipped';

export interface DoctorExamSyncResultItem {
  index: number;
  id?: string;
  hisRecordId?: string | null;
  patientId?: string;
  patientName?: string;
  staffId?: string;
  staffName?: string;
  examKind?: DoctorExamKind;
  isBusyBlocking?: boolean;
  date?: string;
  sourceDate?: string;
  sourceTime?: string;
  startTime?: string;
  endTime?: string;
  durationMinutes?: number;
  note?: string | null;
  status: DoctorExamSyncItemStatus;
  reason?: string;
  record?: DoctorExamBlock;
}

export interface DoctorExamSyncPlan {
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  byKind: Record<DoctorExamKind, number>;
  results: DoctorExamSyncResultItem[];
  upserts: Array<{ id: string; data: DoctorExamBlock }>;
  allCandidateIds: string[];
}

export const isValidIsoDateStr = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

export const isValidHHmmStr = (s: string): boolean => {
  if (!/^\d{2}:\d{2}$/.test(s)) return false;
  const [h, m] = s.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
};

const normalizeExamIsoDate = (raw: unknown): string => {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  if (isValidIsoDateStr(s)) return s;
  const dmy = s.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    return isValidIsoDateStr(iso) ? iso : '';
  }
  const ymd = s.match(/(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
  if (ymd) {
    const iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    return isValidIsoDateStr(iso) ? iso : '';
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
  if (!isValidHHmmStr(hhmm)) return null;
  return { hhmm, full: `${hh}:${mm}:${ss}`, seconds: ss };
};

const shiftIsoDateToWeekend = (isoDate: string, targetDayOfWeek: 0 | 6): string => {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (Number.isNaN(dt.getTime())) return isoDate;
  const currentDow = dt.getUTCDay();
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

export const extractLocalPartsFromDateTime = (raw: unknown): { date: string; hhmm: string; minutes: number } | null => {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  // Local datetime without timezone (e.g. "2026-12-25T13:38" or "2026-12-25 13:38:00")
  const naiveMatch = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (naiveMatch && isValidIsoDateStr(naiveMatch[1])) {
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
  // ISO string with timezone (e.g. "2026-12-25T06:38:00.000Z" saved by App.tsx) -> convert to local time
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/i.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      const mo = String(d.getMonth() + 1).padStart(2, '0');
      const da = String(d.getDate()).padStart(2, '0');
      const h = d.getHours();
      const m = d.getMinutes();
      return {
        date: `${y}-${mo}-${da}`,
        hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
        minutes: h * 60 + m,
      };
    }
  }
  const isoOnly = normalizeExamIsoDate(s);
  if (isoOnly) {
    return { date: isoOnly, hhmm: '', minutes: -1 };
  }
  return null;
};

const extractIsoDateFromDateTime = (raw: unknown): string => {
  const parts = extractLocalPartsFromDateTime(raw);
  if (parts?.date) return parts.date;
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  const ymdMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymdMatch && isValidIsoDateStr(ymdMatch[1])) return ymdMatch[1];
  return normalizeExamIsoDate(s);
};

const sanitizeSafeId = (raw: unknown, maxLen = 80): string => {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  return /^[A-Za-z0-9_.\-:]+$/.test(trimmed) ? trimmed : '';
};

const isDischargeText = (text: string): boolean => {
  if (!text) return false;
  const norm = normalizeText(text);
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

const isBlankOrDotNote = (n: string | null): boolean => {
  if (!n) return true;
  const stripped = n.replace(/^\*?\s*y\s*l[eệ]nh\s*kh[aá]c\s*:?/i, '').trim();
  return !stripped || /^[\.\-\s,;]+$/.test(stripped);
};

// Pure SHA-1 hex helper (uses Web Crypto API; matches Node crypto.createHash('sha1') exactly)
const sha1HexFallback = (input: string): string => {
  const bytes = new TextEncoder().encode(input);
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8));
  }
  const bitLen = bytes.length * 8;
  words[bitLen >> 5] = (words[bitLen >> 5] || 0) | (0x80 << (24 - (bitLen % 32)));
  words[((bitLen + 64 >> 9) << 4) + 15] = bitLen;

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Array<number>(80);

  const rotl = (n: number, s: number) => (n << s) | (n >>> (32 - s));

  for (let i = 0; i < words.length; i += 16) {
    for (let j = 0; j < 16; j++) w[j] = words[i + j] || 0;
    for (let j = 16; j < 80; j++) w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let j = 0; j < 80; j++) {
      let f = 0;
      let k = 0;
      if (j < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + f + e + k + w[j]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  return [h0, h1, h2, h3, h4].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
};

export const computeDoctorExamRecordId = async (hashSource: string): Promise<string> => {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(hashSource);
      const buf = await crypto.subtle.digest('SHA-1', encoded);
      const hex = Array.from(new Uint8Array(buf))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
      return `sys_docexam_${hex.slice(0, 16)}`;
    }
  } catch {
    // fallback below
  }
  return `sys_docexam_${sha1HexFallback(hashSource).slice(0, 16)}`;
};

interface ParsedCandidate {
  index: number;
  item: IncomingDoctorExamItem;
  patient: Patient;
  doctor: Staff;
  deptId: string;
  hisRecordId: string | null;
  sourceDate: string;
  timeInfo: { hhmm: string; full: string; seconds: string };
  note: string | null;
}

export const buildDoctorExamCandidates = async (params: {
  rawExams: IncomingDoctorExamItem[];
  patients: Patient[];
  staff: Staff[];
  currentDept: Department | null;
  fromDate?: string;
  toDate?: string;
  syncScope?: DoctorExamSyncScope;
  durations?: Partial<DoctorExamSyncDurations>;
}): Promise<{
  candidates: Array<{ cand: ParsedCandidate; record: DoctorExamBlock }>;
  skippedResults: DoctorExamSyncResultItem[];
  total: number;
}> => {
  const { rawExams, patients, staff, currentDept, fromDate, toDate } = params;
  const syncScope: DoctorExamSyncScope = params.syncScope === 'DISCHARGE' ? 'DISCHARGE' : 'TREATMENT';
  const durations: DoctorExamSyncDurations = {
    admissionMinutes: params.durations?.admissionMinutes ?? DEFAULT_DOCTOR_EXAM_DURATIONS.admissionMinutes,
    dailyMinutes: params.durations?.dailyMinutes ?? DEFAULT_DOCTOR_EXAM_DURATIONS.dailyMinutes,
    dischargeMinutes: params.durations?.dischargeMinutes ?? DEFAULT_DOCTOR_EXAM_DURATIONS.dischargeMinutes,
    headReviewMinutes: params.durations?.headReviewMinutes ?? DEFAULT_DOCTOR_EXAM_DURATIONS.headReviewMinutes,
  };

  const patientById = new Map<string, Patient>(patients.map(p => [p.id, p]));
  const staffById = new Map<string, Staff>(staff.map(s => [s.id, s]));
  const workingDeptId = currentDept?.id || '';

  const matchPatient = (item: IncomingDoctorExamItem): Patient | null => {
    const pid = sanitizeSafeId(item?.patientId, 80);
    if (pid && patientById.has(pid)) return patientById.get(pid)!;

    const pCode = typeof item?.patientCode === 'string' ? item.patientCode.trim().toLowerCase() : '';
    if (pCode) {
      const byCode =
        (workingDeptId
          ? patients.find(p => String((p as any)?.code || '').trim().toLowerCase() === pCode && p.admittedByDeptId === workingDeptId)
          : undefined) ||
        patients.find(p => String((p as any)?.code || '').trim().toLowerCase() === pCode);
      if (byCode) return byCode;
    }

    const pNameNorm = normalizeText(typeof item?.patientName === 'string' ? item.patientName : '');
    if (pNameNorm) {
      const yobDigits = String(item?.yob || '').replace(/\D/g, '').slice(0, 4);
      const candidates = patients.filter(p => {
        if (workingDeptId && p.admittedByDeptId !== workingDeptId) return false;
        if (normalizeText(p.name) !== pNameNorm) return false;
        if (yobDigits && p.dob) return String(p.dob).slice(0, 4) === yobDigits;
        return true;
      });
      if (candidates.length === 1) return candidates[0];
    }
    return null;
  };

  const matchDoctor = (item: IncomingDoctorExamItem, targetDeptId: string): Staff | null => {
    const sid = sanitizeSafeId(item?.staffId, 80);
    if (sid && staffById.has(sid)) return staffById.get(sid)!;

    const rawDoctor = typeof (item?.doctorName ?? item?.createdBy ?? item?.staffName) === 'string'
      ? String(item?.doctorName ?? item?.createdBy ?? item?.staffName).trim()
      : '';
    if (!rawDoctor) return null;
    const normDoc = normalizeText(rawDoctor)
      .replace(/^(bs|bsc|bsci|bscki|bsckii|ths|ts|ds|ys|dd|ktv)\s+/i, '')
      .trim();
    if (!normDoc) return null;

    const activeCandidates = staff.filter(s => !s.isResigned);
    const exact = activeCandidates.filter(s => {
      const sn = normalizeText(s.name)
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

  const parsed: ParsedCandidate[] = [];
  const skippedResults: DoctorExamSyncResultItem[] = [];

  for (let i = 0; i < rawExams.length; i++) {
    const item = rawExams[i] || {};
    const rawRecId = sanitizeSafeId(item?.hisRecordId ?? item?.recordId ?? item?.soPhieu ?? '', 80);
    const hisRecordId = rawRecId || null;

    const patient = matchPatient(item);
    if (!patient) {
      skippedResults.push({
        index: i,
        hisRecordId,
        patientName: typeof item?.patientName === 'string' ? item.patientName : undefined,
        staffName: typeof (item?.doctorName ?? item?.createdBy ?? item?.staffName) === 'string'
          ? String(item?.doctorName ?? item?.createdBy ?? item?.staffName)
          : undefined,
        status: 'skipped',
        reason: `Không tìm thấy bệnh nhân${item?.patientName ? ` "${item.patientName}"` : ''} khớp trên MedFlow.`,
      });
      continue;
    }

    const targetDeptId = patient.admittedByDeptId || workingDeptId;
    if (!targetDeptId) {
      skippedResults.push({
        index: i,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        status: 'skipped',
        reason: 'Không xác định được khoa của bệnh nhân.',
      });
      continue;
    }

    if (workingDeptId && targetDeptId !== workingDeptId) {
      skippedResults.push({
        index: i,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        status: 'skipped',
        reason: `Bệnh nhân không thuộc ${currentDept?.name || 'khoa đang xem'}.`,
      });
      continue;
    }

    const doctor = matchDoctor(item, targetDeptId);
    if (!doctor) {
      const rawDocLabel = String(item?.doctorName ?? item?.createdBy ?? item?.staffName ?? '').trim();
      skippedResults.push({
        index: i,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        staffName: rawDocLabel || undefined,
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
      skippedResults.push({
        index: i,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        staffId: doctor.id,
        staffName: doctor.name,
        status: 'skipped',
        reason: 'Thiếu hoặc sai định dạng ngày/giờ khám.',
      });
      continue;
    }

    // Filter to selected date range if specified (keep weekend notes whose sourceDate is in range)
    if (fromDate && isValidIsoDateStr(fromDate) && sourceDate < fromDate) {
      skippedResults.push({
        index: i,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        staffId: doctor.id,
        staffName: doctor.name,
        sourceDate,
        sourceTime: timeInfo.full,
        status: 'skipped',
        reason: `Ngoài khoảng ngày đã chọn (trước ${fromDate.split('-').reverse().join('/')}).`,
      });
      continue;
    }
    if (toDate && isValidIsoDateStr(toDate) && sourceDate > toDate) {
      skippedResults.push({
        index: i,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        staffId: doctor.id,
        staffName: doctor.name,
        sourceDate,
        sourceTime: timeInfo.full,
        status: 'skipped',
        reason: `Ngoài khoảng ngày đã chọn (sau ${toDate.split('-').reverse().join('/')}).`,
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

  // Track earliest non-weekend record per patient & per patient+date,
  // and latest non-weekend record per patient+date (for discharge matching)
  const earliestByPatient = new Map<string, ParsedCandidate>();
  const earliestByPatientDate = new Map<string, ParsedCandidate>();
  const latestByPatientDate = new Map<string, ParsedCandidate>();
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
    const prevLatest = latestByPatientDate.get(dayKey);
    if (!prevLatest || p.timeInfo.full > prevLatest.timeInfo.full) {
      latestByPatientDate.set(dayKey, p);
    }
  }

  const nowIso = new Date().toISOString();
  const candidates: Array<{ cand: ParsedCandidate; record: DoctorExamBlock }> = [];
  const dedupIds = new Set<string>();

  for (const cand of parsed) {
    const { item, patient, doctor, deptId, hisRecordId, sourceDate, timeInfo, note } = cand;
    const explicitKind = typeof item?.examKind === 'string' ? item.examKind.trim().toUpperCase() : '';
    const admIsoDate = extractIsoDateFromDateTime(patient?.admissionDate);
    const disIsoDate = extractIsoDateFromDateTime(patient?.dischargeDate);

    const isWeekendSat = timeInfo.seconds === '01' || explicitKind === 'WEEKEND_SAT';
    const isWeekendSun = timeInfo.seconds === '02' || explicitKind === 'WEEKEND_SUN';

    const disLocal = extractLocalPartsFromDateTime(patient?.dischargeDate);
    const matchesDischargeTimeWindow = Boolean(
      disLocal &&
      disLocal.minutes >= 0 &&
      sourceDate === disLocal.date &&
      Math.abs(disLocal.minutes - timeStringToMinutes(timeInfo.hhmm)) <= 20
    );

    const isDischargeCandidate = Boolean(
      item?.isDischarge === true ||
      explicitKind === 'DISCHARGE' ||
      (item?.isDischarge !== false && note && isDischargeText(note)) ||
      (item?.isDischarge !== false && matchesDischargeTimeWindow)
    );

    // Separate mode: DISCHARGE (tab Bệnh nhân kết thúc)
    if (syncScope === 'DISCHARGE') {
      if (isWeekendSat || isWeekendSun) {
        skippedResults.push({
          index: cand.index,
          hisRecordId,
          patientId: patient.id,
          patientName: patient.name,
          staffId: doctor.id,
          staffName: doctor.name,
          sourceDate,
          sourceTime: timeInfo.full,
          status: 'skipped',
          reason: 'Phiếu cuối tuần (:01/:02) không thuộc chế độ Đồng bộ giờ kết thúc.',
        });
        continue;
      }

      const dayLatest = latestByPatientDate.get(`${patient.id}|${sourceDate}`);
      const isLatestOnDischargeDate = Boolean(
        item?.isDischarge !== false &&
        disIsoDate &&
        sourceDate === disIsoDate &&
        dayLatest === cand
      );

      if (!isDischargeCandidate && !isLatestOnDischargeDate) {
        skippedResults.push({
          index: cand.index,
          hisRecordId,
          patientId: patient.id,
          patientName: patient.name,
          staffId: doctor.id,
          staffName: doctor.name,
          sourceDate,
          sourceTime: timeInfo.full,
          status: 'skipped',
          reason: disIsoDate
            ? 'Không phải phiếu khám ra viện/kết thúc (chỉ đồng bộ RV trong chế độ này).'
            : 'Chưa xác định được phiếu ra viện (BN chưa có ngày ra viện và không có ghi chú/cờ RV).',
        });
        continue;
      }

      const examKind: DoctorExamKind = 'DISCHARGE';
      const displayDate = sourceDate;
      const isBusyBlocking = true;
      const durationMinutes = durations.dischargeMinutes;
      const startMin = timeStringToMinutes(timeInfo.hhmm);
      const endTime = minutesToHHmmLocal(startMin + durationMinutes);

      const hashSource = hisRecordId
        ? `${patient.id}:${hisRecordId}`
        : `${patient.id}:${sourceDate}:${timeInfo.full}:${doctor.id}`;
      const recordId = await computeDoctorExamRecordId(hashSource);
      if (dedupIds.has(recordId)) continue;
      dedupIds.add(recordId);

      const record: DoctorExamBlock = {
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
      continue;
    }

    // Separate mode: TREATMENT (tab đang điều trị) — skip discharge rows so they are synced separately
    if (isDischargeCandidate) {
      skippedResults.push({
        index: cand.index,
        hisRecordId,
        patientId: patient.id,
        patientName: patient.name,
        staffId: doctor.id,
        staffName: doctor.name,
        sourceDate,
        sourceTime: timeInfo.full,
        status: 'skipped',
        reason: 'Phiếu ra viện (RV) — hãy chuyển sang mục "Đồng bộ giờ kết thúc" để đồng bộ riêng.',
      });
      continue;
    }

    let examKind: DoctorExamKind = 'DAILY';
    let displayDate = sourceDate;
    let isBusyBlocking = true;
    let durationMinutes = durations.dailyMinutes;

    const dayEarliest = earliestByPatientDate.get(`${patient.id}|${sourceDate}`);
    const isLaterSameDay = Boolean(dayEarliest && dayEarliest !== cand && timeInfo.full > dayEarliest.timeInfo.full);

    if (isWeekendSat) {
      examKind = 'WEEKEND_SAT';
      displayDate = shiftIsoDateToWeekend(sourceDate, 6);
      isBusyBlocking = false;
      durationMinutes = durations.dailyMinutes;
    } else if (isWeekendSun) {
      examKind = 'WEEKEND_SUN';
      displayDate = shiftIsoDateToWeekend(sourceDate, 0);
      isBusyBlocking = false;
      durationMinutes = durations.dailyMinutes;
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
      durationMinutes = durations.admissionMinutes;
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
      durationMinutes = durations.headReviewMinutes;
    } else {
      examKind = 'DAILY';
      isBusyBlocking = true;
      durationMinutes = durations.dailyMinutes;
    }

    const startMin = timeStringToMinutes(timeInfo.hhmm);
    const endTime = minutesToHHmmLocal(startMin + durationMinutes);

    const hashSource = hisRecordId
      ? `${patient.id}:${hisRecordId}`
      : `${patient.id}:${sourceDate}:${timeInfo.full}:${doctor.id}`;
    const recordId = await computeDoctorExamRecordId(hashSource);
    if (dedupIds.has(recordId)) continue;
    dedupIds.add(recordId);

    const record: DoctorExamBlock = {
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

  return { candidates, skippedResults, total: rawExams.length };
};

export const diffDoctorExamCandidates = (
  total: number,
  candidates: Array<{ cand: ParsedCandidate; record: DoctorExamBlock }>,
  skippedResults: DoctorExamSyncResultItem[],
  existingMap: Map<string, DoctorExamBlock> | null
): DoctorExamSyncPlan => {
  const byKind: Record<DoctorExamKind, number> = {
    ADMISSION: 0,
    DAILY: 0,
    HEAD_REVIEW: 0,
    DISCHARGE: 0,
    WEEKEND_SAT: 0,
    WEEKEND_SUN: 0,
  };

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  const upserts: Array<{ id: string; data: DoctorExamBlock }> = [];
  const results: DoctorExamSyncResultItem[] = [];

  for (const { cand, record } of candidates) {
    byKind[record.examKind] = (byKind[record.examKind] || 0) + 1;
    const existing = existingMap?.get(record.id);

    const isSame = Boolean(
      existing &&
      existing.staffId === record.staffId &&
      existing.examKind === record.examKind &&
      existing.date === record.date &&
      existing.sourceDate === record.sourceDate &&
      existing.sourceTime === record.sourceTime &&
      existing.startTime === record.startTime &&
      existing.endTime === record.endTime &&
      existing.durationMinutes === record.durationMinutes &&
      existing.isBusyBlocking === record.isBusyBlocking &&
      (existing.note || null) === (record.note || null)
    );

    if (!existing) {
      created++;
      upserts.push({ id: record.id, data: record });
      results.push({
        index: cand.index,
        id: record.id,
        hisRecordId: record.hisRecordId,
        patientId: record.patientId,
        patientName: record.patientName,
        staffId: record.staffId,
        staffName: record.staffName,
        examKind: record.examKind,
        isBusyBlocking: record.isBusyBlocking,
        date: record.date,
        sourceDate: record.sourceDate,
        sourceTime: record.sourceTime,
        startTime: record.startTime,
        endTime: record.endTime,
        durationMinutes: record.durationMinutes,
        note: record.note,
        status: 'created',
        record,
      });
    } else if (!isSame) {
      updated++;
      upserts.push({ id: record.id, data: record });
      results.push({
        index: cand.index,
        id: record.id,
        hisRecordId: record.hisRecordId,
        patientId: record.patientId,
        patientName: record.patientName,
        staffId: record.staffId,
        staffName: record.staffName,
        examKind: record.examKind,
        isBusyBlocking: record.isBusyBlocking,
        date: record.date,
        sourceDate: record.sourceDate,
        sourceTime: record.sourceTime,
        startTime: record.startTime,
        endTime: record.endTime,
        durationMinutes: record.durationMinutes,
        note: record.note,
        status: 'updated',
        record,
      });
    } else {
      unchanged++;
      results.push({
        index: cand.index,
        id: record.id,
        hisRecordId: record.hisRecordId,
        patientId: record.patientId,
        patientName: record.patientName,
        staffId: record.staffId,
        staffName: record.staffName,
        examKind: record.examKind,
        isBusyBlocking: record.isBusyBlocking,
        date: record.date,
        sourceDate: record.sourceDate,
        sourceTime: record.sourceTime,
        startTime: record.startTime,
        endTime: record.endTime,
        durationMinutes: record.durationMinutes,
        note: record.note,
        status: 'unchanged',
        record,
      });
    }
  }

  for (const sk of skippedResults) {
    results.push(sk);
  }
  results.sort((a, b) => a.index - b.index);

  return {
    total,
    created,
    updated,
    unchanged,
    skipped: skippedResults.length,
    byKind,
    results,
    upserts,
    allCandidateIds: candidates.map(c => c.record.id),
  };
};

export const DOCTOR_EXAM_EXTENSION_SNIPPET = `// content-medflow.js (chạy trên tab MedFlow)
// Hỗ trợ đồng bộ tách biệt:
//   syncScope === 'TREATMENT' -> Tab đang điều trị (VV, KB, TK, :01/:02)
//   syncScope === 'DISCHARGE' -> Tab bệnh nhân kết thúc (RV)
window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
  if (event.data.type !== 'MEDFLOW_REQUEST_DOCTOR_EXAMS_SYNC') return;

  const {
    requestId, syncScope = 'TREATMENT', deptId, deptName,
    fromDate, toDate, fromDateDisplay, toDateDisplay
  } = event.data;

  const isDischarge = syncScope === 'DISCHARGE';
  window.postMessage({
    type: 'MEDFLOW_SYNC_DOCTOR_EXAMS_PROGRESS',
    requestId,
    syncScope,
    message: isDischarge
      ? \`Đang đọc giờ kết thúc (RV) từ tab Bệnh nhân kết thúc (\${fromDateDisplay} – \${toDateDisplay})...\`
      : \`Đang đọc phiếu điều trị VNPT-HIS (\${fromDateDisplay} – \${toDateDisplay})...\`
  }, window.location.origin);

  chrome.runtime.sendMessage(
    {
      action: isDischarge ? 'SCRAPE_HIS_DISCHARGE_EXAMS' : 'SCRAPE_HIS_DOCTOR_EXAMS',
      requestId, syncScope, deptId, deptName, fromDate, toDate, fromDateDisplay, toDateDisplay
    },
    (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        window.postMessage({
          type: 'MEDFLOW_SYNC_DOCTOR_EXAMS_ERROR',
          requestId,
          syncScope,
          error: res?.error || (isDischarge
            ? 'Không lấy được giờ kết thúc. Hãy chuyển sang tab Bệnh nhân kết thúc trên VNPT-HIS.'
            : 'Không lấy được phiếu điều trị từ VNPT-HIS.')
        }, window.location.origin);
        return;
      }

      // Mỗi phần tử trong res.exams:
      // { hisRecordId, patientName, patientCode?, yob?, doctorName, recordDateTime: 'DD/MM/YYYY HH:mm:ss', note?, isDischarge? }
      window.postMessage({
        type: 'MEDFLOW_SYNC_DOCTOR_EXAMS',
        requestId,
        syncScope,
        deptId,
        deptName,
        fromDate,
        toDate,
        exams: res.exams || []
      }, window.location.origin);
    }
  );
});`;
