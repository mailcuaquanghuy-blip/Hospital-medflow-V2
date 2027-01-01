
import { Appointment, AppointmentStatus, AttendanceRecord, AttendanceStatus, Staff, Procedure, Patient, ConflictDetail, DepartmentType, DoctorExamBlock, DoctorExamKind } from '../types';
import { BUSINESS_HOURS, OFFICE_SHIFTS, DEPARTMENTS } from '../constants';

let globalDoctorExamBlocks: DoctorExamBlock[] = [];

export const setGlobalDoctorExamBlocks = (blocks: DoctorExamBlock[]) => {
  globalDoctorExamBlocks = Array.isArray(blocks) ? blocks : [];
};

export const getGlobalDoctorExamBlocks = (): DoctorExamBlock[] => globalDoctorExamBlocks;

export const getDoctorExamKindLabel = (kind: DoctorExamKind): string => {
  switch (kind) {
    case 'ADMISSION':
      return 'khám vào viện';
    case 'HEAD_REVIEW':
      return 'BS trưởng khoa khám lại';
    case 'DISCHARGE':
      return 'khám ra viện';
    case 'WEEKEND_SAT':
      return 'phiếu T7';
    case 'WEEKEND_SUN':
      return 'phiếu CN';
    case 'DAILY':
    default:
      return 'khám hàng ngày';
  }
};

/**
 * Checks whether a doctor exam block falls on a day/shift where the doctor is marked off
 * or on a department holiday without DUTY status.
 * Weekend marker notes (:01 / :02, WEEKEND_SAT / WEEKEND_SUN) are strictly exempted.
 */
export const getDoctorExamAttendanceConflict = (
  block: DoctorExamBlock | null | undefined,
  attendanceRecords: AttendanceRecord[] | undefined,
  staffList?: Staff[]
): string | null => {
  if (!block) return null;
  const sourceTime = block.sourceTime || '';
  if (
    block.examKind === 'WEEKEND_SAT' ||
    block.examKind === 'WEEKEND_SUN' ||
    !block.isBusyBlocking ||
    sourceTime.endsWith(':01') ||
    sourceTime.endsWith(':02')
  ) {
    return null;
  }
  if (!attendanceRecords || attendanceRecords.length === 0) return null;

  const examDate = block.date || block.sourceDate;
  if (!examDate) return null;

  const sMember = staffList ? getStaffFromCache(staffList, block.staffId) : undefined;
  const deptId = sMember?.deptId || block.deptId;
  const doctorName = block.staffName || sMember?.name || 'Bác sĩ';
  const kindLabel = getDoctorExamKindLabel(block.examKind);

  const isHoliday = attendanceRecords.some(
    r =>
      (r.staffId === `holiday_dept_${deptId}` || r.staffId === `holiday_${deptId}`) &&
      r.date === examDate &&
      r.status === AttendanceStatus.OFF_FULL
  );

  const attendance = attendanceRecords.find(
    r => r.staffId === block.staffId && r.date === examDate
  );

  if (isHoliday) {
    if (!attendance || attendance.status !== AttendanceStatus.DUTY) {
      return `Ngày nghỉ toàn khoa — ${doctorName} không trực (${kindLabel} ${block.startTime})`;
    }
    return null;
  }

  if (!attendance) return null;

  if (attendance.status === AttendanceStatus.OFF_FULL) {
    return `${doctorName} nghỉ cả ngày (${kindLabel} ${block.startTime})`;
  }

  const startMin = timeStringToMinutes(block.startTime);
  const endMin = Math.max(startMin + 1, timeStringToMinutes(block.endTime));

  if (attendance.status === AttendanceStatus.OFF_MORNING) {
    const shift1 = OFFICE_SHIFTS[0];
    const s1Start = timeStringToMinutes(shift1.start);
    const s1End = timeStringToMinutes(shift1.end);
    if (Math.max(startMin, s1Start) < Math.min(endMin, s1End)) {
      return `${doctorName} nghỉ sáng (${kindLabel} ${block.startTime})`;
    }
  } else if (attendance.status === AttendanceStatus.OFF_AFTERNOON) {
    const shift2 = OFFICE_SHIFTS[1];
    const s2Start = timeStringToMinutes(shift2.start);
    const s2End = timeStringToMinutes(shift2.end);
    if (Math.max(startMin, s2Start) < Math.min(endMin, s2End)) {
      return `${doctorName} nghỉ chiều (${kindLabel} ${block.startTime})`;
    }
  }

  return null;
};

/**
 * Returns true if a procedure acts as a prerequisite ("chặn trước — phải thực hiện đầu tiên")
 * in its department. In addition to explicit `isPreRequisite`, `Khám hàng ngày` and
 * `Đi buồng hàng ngày` are always treated as prerequisite procedures.
 */
export const isPreRequisiteProcedure = (proc?: Procedure | null): boolean => {
  if (!proc) return false;
  if (proc.isPreRequisite) return true;
  const n = (proc.name || '').toLowerCase().trim();
  return (
    n.includes('khám hàng ngày') ||
    n.includes('kham hang ngay') ||
    n.includes('đi buồng hàng ngày') ||
    n.includes('di buong hang ngay')
  );
};

/**
 * Returns true if a procedure represents a doctor exam / ward round / admin entry
 * so that exam-vs-exam overlaps do NOT emit warnings (only exam-vs-procedure warns).
 */
export const isExamLikeProcedure = (proc?: Procedure | null): boolean => {
  if (!proc) return false;
  if (isPreRequisiteProcedure(proc)) return true;
  const cat = (proc.category || '').toLowerCase().trim();
  if (cat === 'hành chính' || cat === 'hanh chinh') return true;
  const n = (proc.name || '').toLowerCase().trim();
  return (
    n.includes('đi buồng') ||
    n.includes('di buong') ||
    n.includes('khám vào viện') ||
    n.includes('kham vao vien') ||
    n.includes('khám ra viện') ||
    n.includes('kham ra vien') ||
    n.includes('khám hàng ngày') ||
    n.includes('kham hang ngay') ||
    n.includes('khám bệnh') ||
    n.includes('kham benh')
  );
};

const normalizeDeptMatchText = (value?: string | null): string => {
  if (!value) return '';
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
};

const isLabDeptId = (value?: string | null): boolean => {
  const norm = normalizeDeptMatchText(value);
  if (!norm) return false;
  if (norm === 'dept_xetnghiem' || norm.includes('xetnghiem') || norm.includes('xet nghiem')) {
    return true;
  }
  const dept = DEPARTMENTS.find(d => d.id.toLowerCase() === value!.toLowerCase().trim());
  if (dept) {
    const dName = normalizeDeptMatchText(dept.name);
    if (dName.includes('xet nghiem')) return true;
  }
  return false;
};

const isTimeOnlySupportDeptId = (value?: string | null): boolean => {
  if (isLabDeptId(value)) return true;
  const norm = normalizeDeptMatchText(value);
  if (!norm) return false;
  if (
    norm === 'dept_cdha' ||
    norm === 'dept_phcn' ||
    norm.includes('cdha') ||
    norm.includes('chan doan hinh anh') ||
    norm.includes('phcn') ||
    norm.includes('phuc hoi chuc nang')
  ) {
    return true;
  }
  const dept = DEPARTMENTS.find(d => d.id.toLowerCase() === value!.toLowerCase().trim());
  if (dept) {
    const dName = normalizeDeptMatchText(dept.name);
    if (dName.includes('chan doan hinh anh') || dName.includes('phuc hoi chuc nang')) {
      return true;
    }
  }
  return false;
};

/**
 * Returns true if a procedure/appointment belongs to Xét nghiệm (dept_xetnghiem).
 */
export const isLabProcedure = (
  proc?: Procedure | null,
  deptId?: string | null
): boolean => {
  if (isLabDeptId(proc?.deptId) || isLabDeptId(deptId)) return true;
  if (proc?.id?.startsWith('pr_xn_') || proc?.id === 'pr5') return true;
  return false;
};

/**
 * Returns true if a procedure/appointment belongs to a time-only support department
 * synced from HIS (Xét nghiệm, CĐHA, PHCN).
 * Patient time overlaps between clinical ward procedures and these services MUST still
 * warn (level 1) and be avoided when finding free slots; they only skip performer/machine checks.
 */
export const isTimeOnlySupportProcedure = (
  proc?: Procedure | null,
  deptId?: string | null
): boolean => {
  if (isLabProcedure(proc, deptId)) return true;
  if (isTimeOnlySupportDeptId(proc?.deptId) || isTimeOnlySupportDeptId(deptId)) return true;
  if (
    proc?.id?.startsWith('pr_cdha_') ||
    proc?.id?.startsWith('pr_phcn_') ||
    proc?.id === 'pr4'
  ) {
    return true;
  }
  return false;
};

export interface DoctorExamProcedureConflictItem {
  apptId: string;
  patientName: string;
  procedureName: string;
  startTime: string;
  endTime: string;
  reason: 'DOCTOR_BUSY' | 'PREREQ' | 'POSTREQ';
  message: string;
}

/**
 * Finds real (non-exam) procedures that conflict with a doctor exam block.
 * Exam-vs-exam overlaps and weekend marker notes (:01 / :02) NEVER produce conflicts.
 */
export const getDoctorExamProcedureConflicts = (
  block: DoctorExamBlock | null | undefined,
  appointments: Appointment[],
  procedures: Procedure[],
  patients: Patient[]
): DoctorExamProcedureConflictItem[] => {
  if (!block || !block.isBusyBlocking) return [];
  const sourceTime = block.sourceTime || '';
  if (
    block.examKind === 'WEEKEND_SAT' ||
    block.examKind === 'WEEKEND_SUN' ||
    sourceTime.endsWith(':01') ||
    sourceTime.endsWith(':02')
  ) {
    return [];
  }

  const bStart = timeStringToMinutes(block.startTime);
  const bEnd = timeStringToMinutes(block.endTime);
  if (bEnd <= bStart) return [];

  const isFromSept5 = block.date >= '2026-09-05';
  const results: DoctorExamProcedureConflictItem[] = [];
  const seenApptIds = new Set<string>();

  for (const appt of appointments) {
    if (!appt || appt.isDeleted) continue;
    if (appt.date !== block.date) continue;

    const proc = getProcFromCache(procedures, appt.procedureId);
    // Strictly skip exam-like appointments (giờ khám trùng giờ khám thì không cảnh báo)
    // and time-only support services (Xét nghiệm, CĐHA, PHCN không tính trùng với thủ thuật/giờ khám ở khoa)
    if (isExamLikeProcedure(proc) || isTimeOnlySupportProcedure(proc, appt.deptId)) continue;

    const aStart = timeStringToMinutes(appt.startTime);
    const aEnd = timeStringToMinutes(appt.endTime);
    if (aEnd <= aStart) continue;

    const patient = getPatientFromCache(patients, appt.patientId);
    const pName = patient?.name || 'Bệnh nhân';
    const procName = proc?.name || 'Thủ thuật';

    // 1) Prerequisite check: ADMISSION / DAILY must finish before patient's non-independent procedures in same dept
    const procDeptId = proc?.deptId || appt.deptId || '';
    if (
      (block.examKind === 'ADMISSION' || block.examKind === 'DAILY') &&
      appt.patientId === block.patientId &&
      !proc?.isIndependent &&
      (!procDeptId || procDeptId === block.deptId) &&
      aStart <= bEnd
    ) {
      seenApptIds.add(appt.id);
      results.push({
        apptId: appt.id,
        patientName: pName,
        procedureName: procName,
        startTime: appt.startTime,
        endTime: appt.endTime,
        reason: 'PREREQ',
        message: `Thủ thuật "${procName}" (${appt.startTime}–${appt.endTime}) trước/chưa qua lịch chặn trước (${getDoctorExamKindLabel(block.examKind)} ${block.startTime}–${block.endTime})`,
      });
      continue;
    }

    // 1b) Post-requisite check: DISCHARGE (RV) must happen after patient's non-independent procedures in same dept
    if (
      block.examKind === 'DISCHARGE' &&
      appt.patientId === block.patientId &&
      !proc?.isIndependent &&
      (!procDeptId || procDeptId === block.deptId) &&
      aEnd >= bStart
    ) {
      seenApptIds.add(appt.id);
      results.push({
        apptId: appt.id,
        patientName: pName,
        procedureName: procName,
        startTime: appt.startTime,
        endTime: appt.endTime,
        reason: 'POSTREQ',
        message: `Thủ thuật "${procName}" (${appt.startTime}–${appt.endTime}) sau/chưa xong trước lịch chặn sau (${getDoctorExamKindLabel(block.examKind)} ${block.startTime}–${block.endTime})`,
      });
      continue;
    }

    // 2) Doctor busy overlap check with real procedure
    const isDoctorInAppt =
      appt.staffId === block.staffId ||
      appt.assistant1Id === block.staffId ||
      appt.assistant2Id === block.staffId;
    if (!isDoctorInAppt) continue;

    const intervals = getStaffBusyIntervalsInAppointment(proc, block.staffId, aStart, appt);
    const hasOverlap = intervals.some(cInt =>
      isFromSept5
        ? Math.max(cInt.start, bStart) <= Math.min(cInt.end, bEnd)
        : Math.max(cInt.start, bStart) < Math.min(cInt.end, bEnd)
    );
    if (hasOverlap && !seenApptIds.has(appt.id)) {
      seenApptIds.add(appt.id);
      results.push({
        apptId: appt.id,
        patientName: pName,
        procedureName: procName,
        startTime: appt.startTime,
        endTime: appt.endTime,
        reason: 'DOCTOR_BUSY',
        message: `Trùng ${procName} — BN "${pName}" (${appt.startTime}–${appt.endTime})`,
      });
    }
  }

  return results;
};

const timeStringToMinutesCache = new Map<string, number>();
const minutesToTimeStringCache = new Map<number, string>();

export const minutesToPixels = (minutes: number, pixelsPerMinute: number = 2) => {
  return minutes * pixelsPerMinute;
};

export const timeStringToMinutes = (time: string | undefined): number => {
  if (!time) return 0;
  const cached = timeStringToMinutesCache.get(time);
  if (cached !== undefined) return cached;
  const parts = time.split(':');
  if (parts.length < 2) return 0;
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  const res = h * 60 + m;
  if (timeStringToMinutesCache.size < 1000) {
    timeStringToMinutesCache.set(time, res);
  }
  return res;
};

export const minutesToTimeString = (totalMinutes: number | undefined): string => {
  if (totalMinutes === undefined || isNaN(totalMinutes)) return '00:00';
  const cached = minutesToTimeStringCache.get(totalMinutes);
  if (cached !== undefined) return cached;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const res = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
  if (minutesToTimeStringCache.size < 1500) {
    minutesToTimeStringCache.set(totalMinutes, res);
  }
  return res;
};

export const isInsideOfficeHours = (startMin: number, endMin: number): boolean => {
  return OFFICE_SHIFTS.some(shift => {
    const shiftStart = timeStringToMinutes(shift.start);
    const shiftEnd = timeStringToMinutes(shift.end);
    return startMin >= shiftStart && endMin <= shiftEnd;
  });
};

// ConflictDetail is now imported from types.ts

export const getRoleShortLabel = (role: string): string => {
    if (!role) return '';
    switch(role) {
        case 'Doctor':
        case 'Bác sĩ':
        case 'Bác sỹ':
        case 'BS':
            return 'BS';
        case 'Technician':
        case 'Kỹ thuật viên':
        case 'KTV':
            return 'KTV';
        case 'Nurse':
        case 'Điều dưỡng':
        case 'ĐD':
            return 'ĐD';
        case 'PhysicianAssistant':
        case 'Y sĩ':
        case 'Y sỹ':
        case 'YS':
            return 'YS';
        case 'Pharmacist':
        case 'Dược sĩ':
        case 'Dược sỹ':
        case 'DS':
            return 'DS';
        default:
            return role;
    }
};

export const getRoleLabel = (role: string, short = false) => {
    if (short) return getRoleShortLabel(role);
    switch(role) {
        case 'Doctor': return 'Bác sĩ';
        case 'Technician': return 'KTV';
        case 'Nurse': return 'Điều dưỡng';
        case 'PhysicianAssistant': return 'Y sĩ';
        case 'Pharmacist': return 'Dược sĩ';
        default: return role;
    }
}

export const formatDate = (dateStr: string): string => {
  if (!dateStr) return '';
  if (dateStr.includes('/')) return dateStr; // Already formatted
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
};

const vnDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const vnTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

const localDateCache = new Map<string, string>();
const localTimeCache = new Map<string, number | null>();

export const getLocalDateString = (isoStr: string | null | undefined): string => {
  if (!isoStr) return '';
  const cached = localDateCache.get(isoStr);
  if (cached !== undefined) return cached;
  const trimmed = isoStr.trim();
  let res = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    res = trimmed;
  } else {
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      try {
        res = vnDateFormatter.format(d);
      } catch {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        res = `${year}-${month}-${day}`;
      }
    } else {
      res = trimmed.split('T')[0] || trimmed.split(' ')[0] || '';
    }
  }
  if (localDateCache.size < 2000) {
    localDateCache.set(isoStr, res);
  }
  return res;
};

export const getPatientDischargeTag = (patient?: { status?: string; dischargeDate?: string | null } | null): string | null => {
  if (!patient) return null;
  const dischargeDateStr = getLocalDateString(patient.dischargeDate);
  if (dischargeDateStr) {
    const parts = dischargeDateStr.split('-');
    if (parts.length === 3) {
      return `Ra viện ${parts[2]}/${parts[1]}`;
    }
  }
  if (patient.status === 'DISCHARGED') {
    return 'Ra viện';
  }
  return null;
};

export const isStaffResignedOnDate = (staff: Staff | undefined | null, date: string): boolean => {
  if (!staff) return false;
  if (!staff.isResigned) return false;
  if (!staff.resignationDate) return true;
  return date >= staff.resignationDate;
};

export const isStaffActiveOnDate = (staff: Staff | undefined | null, date?: string): boolean => {
  if (!staff) return false;
  if (!date) return !staff.isResigned;
  return !isStaffResignedOnDate(staff, date);
};

export const getLocalTimeMinutes = (isoStr: string | null | undefined): number | null => {
  if (!isoStr) return null;
  const cached = localTimeCache.get(isoStr);
  if (cached !== undefined) return cached;
  const trimmed = isoStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    localTimeCache.set(isoStr, null);
    return null;
  }
  let res: number | null = null;
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    try {
      const timeParts = vnTimeFormatter.format(d).split(':');
      const h = parseInt(timeParts[0], 10);
      const m = parseInt(timeParts[1], 10);
      if (!isNaN(h) && !isNaN(m)) res = h * 60 + m;
    } catch {
      res = d.getHours() * 60 + d.getMinutes();
    }
  } else {
    const timePart = trimmed.includes('T') ? trimmed.split('T')[1] : (trimmed.includes(' ') ? trimmed.split(' ')[1] : '');
    if (timePart) {
      const cleanTime = timePart.split('.')[0].replace('Z', '');
      const parts = cleanTime.split(':');
      if (parts.length >= 2) {
        const h = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        if (!isNaN(h) && !isNaN(m)) res = h * 60 + m;
      }
    }
  }
  if (localTimeCache.size < 2000) {
    localTimeCache.set(isoStr, res);
  }
  return res;
};

const procMapCache = new WeakMap<Procedure[], Map<string, Procedure>>();
const staffMapCache = new WeakMap<Staff[], Map<string, Staff>>();
const patientMapCache = new WeakMap<Patient[], Map<string, Patient>>();
interface CachedDayMap {
  length: number;
  lastItem?: Appointment;
  map: Map<string, Appointment[]>;
}
const dayApptsCache = new WeakMap<Appointment[], CachedDayMap>();

const getProcFromCache = (arr: Procedure[], id: string | undefined): Procedure | undefined => {
  if (!id || !arr) return undefined;
  let map = procMapCache.get(arr);
  if (!map) {
    map = new Map(arr.map(p => [p.id, p]));
    procMapCache.set(arr, map);
  }
  return map.get(id);
};

const getStaffFromCache = (arr: Staff[], id: string | undefined): Staff | undefined => {
  if (!id || !arr) return undefined;
  let map = staffMapCache.get(arr);
  if (!map) {
    map = new Map(arr.map(s => [s.id, s]));
    staffMapCache.set(arr, map);
  }
  return map.get(id);
};

const getPatientFromCache = (arr: Patient[], id: string | undefined): Patient | undefined => {
  if (!id || !arr) return undefined;
  let map = patientMapCache.get(arr);
  if (!map) {
    map = new Map(arr.map(p => [p.id, p]));
    patientMapCache.set(arr, map);
  }
  return map.get(id);
};

const getDayAppointmentsFromCache = (arr: Appointment[], date: string): Appointment[] => {
  if (!arr || !date) return [];
  let cached = dayApptsCache.get(arr);
  if (!cached || cached.length !== arr.length || (arr.length > 0 && cached.lastItem !== arr[arr.length - 1])) {
    const map = new Map<string, Appointment[]>();
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      if (!a.date || a.isDeleted) continue;
      const list = map.get(a.date);
      if (list) {
        list.push(a);
      } else {
        map.set(a.date, [a]);
      }
    }
    cached = { length: arr.length, lastItem: arr[arr.length - 1], map };
    dayApptsCache.set(arr, cached);
  }
  return cached.map.get(date) || [];
};

export const getStaffBusyIntervalsInAppointment = (
  proc: Procedure | undefined, 
  personId: string, 
  baseStart: number, 
  apptData?: Partial<Appointment>
): { start: number; end: number }[] => {
  if (!proc || !personId) return [];

  let duration = proc.durationMinutes;
  if (apptData?.startTime && apptData?.endTime) {
    duration = timeStringToMinutes(apptData.endTime) - timeStringToMinutes(apptData.startTime);
  }

  let option = proc.durationOptions?.find(o => o.id === apptData?.selectedDurationOptionId);
  if (!option && (!apptData?.selectedDurationOptionId || apptData?.selectedDurationOptionId === 'default')) {
    option = proc.durationOptions?.find(o => o.isDefault);
  }

  const allowSame = apptData?.allowSameAssistant !== undefined 
    ? apptData.allowSameAssistant 
    : (option?.allowSameAssistant !== undefined ? option.allowSameAssistant : (proc.allowSameAssistant || false));

  const isMain = (apptData?.staffId === personId);
  const isAsst1 = (apptData?.assistant1Id === personId);
  const isAsst2 = (apptData?.assistant2Id === personId) || (allowSame && isAsst1 && (!apptData?.assistant2Id || apptData?.assistant2Id === apptData?.assistant1Id));

  if (!isMain && !isAsst1 && !isAsst2) return [];

  const rawIntervals: { start: number; end: number }[] = [];

  if (isMain) {
    const s = (apptData?.mainBusyStart !== undefined && apptData?.mainBusyStart !== null)
      ? apptData.mainBusyStart
      : (option?.mainBusyStart ?? proc.mainBusyStart ?? 0);
    const e = (apptData?.mainBusyEnd !== undefined && apptData?.mainBusyEnd !== null)
      ? apptData.mainBusyEnd
      : (option?.mainBusyEnd ?? proc.mainBusyEnd ?? proc.busyMinutes ?? proc.durationMinutes ?? duration);
    if (e > s) {
      rawIntervals.push({ start: baseStart + s, end: baseStart + e });
    }
  }
  if (isAsst1) {
    const s = (apptData?.asst1BusyStart !== undefined && apptData?.asst1BusyStart !== null)
      ? apptData.asst1BusyStart
      : (option?.asst1BusyStart ?? proc.asst1BusyStart ?? 0);
    const e = (apptData?.asst1BusyEnd !== undefined && apptData?.asst1BusyEnd !== null)
      ? apptData.asst1BusyEnd
      : (option?.asst1BusyEnd !== undefined && option?.asst1BusyEnd !== null
          ? option.asst1BusyEnd 
          : (proc.asst1BusyEnd ?? proc.assistant1BusyMinutes ?? (apptData?.assistant1Id ? (proc.durationMinutes ?? duration) : 0)));
    if (e > s) {
      rawIntervals.push({ start: baseStart + s, end: baseStart + e });
    }
  }
  if (isAsst2) {
    const s = (apptData?.asst2BusyStart !== undefined && apptData?.asst2BusyStart !== null)
      ? apptData.asst2BusyStart
      : (option?.asst2BusyStart ?? proc.asst2BusyStart ?? 0);
    const e = (apptData?.asst2BusyEnd !== undefined && apptData?.asst2BusyEnd !== null)
      ? apptData.asst2BusyEnd
      : (option?.asst2BusyEnd !== undefined && option?.asst2BusyEnd !== null
          ? option.asst2BusyEnd 
          : (proc.asst2BusyEnd ?? proc.assistant2BusyMinutes ?? (apptData?.assistant2Id ? (proc.durationMinutes ?? duration) : 0)));
    if (e > s) {
      rawIntervals.push({ start: baseStart + s, end: baseStart + e });
    }
  }

  return rawIntervals;
};

export const checkConflict = (
  newStart: string,
  newEnd: string,
  newDate: string,
  staffId: string,
  patientId: string | undefined,
  existingAppointments: Appointment[],
  staffList: Staff[],
  procedures: Procedure[],
  attendanceRecords: AttendanceRecord[],
  patients: Patient[],
  procedureId?: string,
  excludeAppointmentId?: string,
  assistant1Id?: string | null,
  assistant2Id?: string | null,
  newApptData?: Partial<Appointment>,
  doctorExamBlocks?: DoctorExamBlock[]
): { 
  hasConflict: boolean; 
  reason: string | null; 
  conflictDetails: ConflictDetail[]; 
  assignedMachineId?: string; 
  isOvertime: boolean; 
  isOutsideOfficeHours: boolean;
  conflictUntilMin?: number;
} => {
  let startMin = timeStringToMinutes(newStart);
  let endMin = timeStringToMinutes(newEnd);
  const currentProc = getProcFromCache(procedures, procedureId);
  const staff = getStaffFromCache(staffList, staffId);
  
  const conflictDetails: ConflictDetail[] = [];
  let conflictUntilMin: number | undefined;

  if (startMin > endMin) {
    conflictDetails.push({ message: `Giờ kết thúc (${newEnd}) không thể trước giờ bắt đầu (${newStart}).`, level: 1 });
    const duration = currentProc?.durationMinutes || 25;
    endMin = startMin + duration;
  } else if (startMin === endMin) {
    conflictDetails.push({ message: `Giờ kết thúc (${newEnd}) không thể bằng hoặc trước giờ bắt đầu (${newStart}).`, level: 1 });
  }

  // Referral check for SUPPORT departments
  if (patientId && procedureId) {
    const currentPatient = getPatientFromCache(patients, patientId);
    const proc = getProcFromCache(procedures, procedureId);
    if (currentPatient && proc) {
      const procDept = DEPARTMENTS.find(d => d.id === proc.deptId);
      if (procDept && procDept.type === DepartmentType.SUPPORT) {
        const referral = currentPatient.referrals?.find(r => {
          const s = (r.specialty || '').toLowerCase();
          const dId = procDept.id.toLowerCase();
          const dName = procDept.name.toLowerCase();
          return (
            s === dId || s === dName || dName.includes(s) || s.includes(dName) ||
            (s.includes('phcn') && dId.includes('phcn')) ||
            (s.includes('cdha') && dId.includes('cdha')) ||
            (s.includes('xetnghiem') && dId.includes('xetnghiem')) ||
            (s.includes('duoc') && dId.includes('duoc')) ||
            (dId === 'dept_phcn' && s === 'dept_phcn') ||
            (dId === 'dept_cdha' && s === 'dept_cdha') ||
            (dId === 'dept_xetnghiem' && s === 'dept_xetnghiem')
          );
        });
        if (!referral) {
          conflictDetails.push({ message: `Bệnh nhân chưa được gửi khám chuyên khoa này.`, level: 1 });
        } else if (procDept.id === 'dept_cdha' || procDept.id === 'dept_xetnghiem') {
          // Check if designated
          const allowedIds = referral.procedureIds || [];
          if (allowedIds.length > 0 && !allowedIds.includes(procedureId)) {
            conflictDetails.push({ message: `Lịch trình này chưa được khoa lâm sàng chỉ định cho chuyên khoa này.`, level: 1 });
          }
          
          // Check if performed more than once on this date
          const alreadyExists = existingAppointments.some(appt => 
            appt.patientId === patientId &&
            appt.procedureId === procedureId &&
            appt.date === newDate &&
            appt.id !== excludeAppointmentId
          );
          if (alreadyExists) {
            conflictDetails.push({ message: `Lịch trình này chỉ được thực hiện tối đa 1 lần trong ngày.`, level: 1 });
          }
          
          // Check after referral time (if timestamp exists)
          if (referral.timestamp) {
            const refMin = timeStringToMinutes(referral.timestamp);
            if (startMin < refMin) {
              conflictDetails.push({ message: `Thời gian thực hiện lịch trình phải sau thời gian gửi khám (${referral.timestamp}).`, level: 1 });
            }
          }
        }
      }
    }
  }

  // Bed conflict check / Admission & Discharge checks
  if (patientId && patients.length > 0) {
    const currentPatient = getPatientFromCache(patients, patientId);
    if (currentPatient) {
      // Check admission date & time
      if (currentPatient.admissionDate) {
        const admissionDateStr = getLocalDateString(currentPatient.admissionDate);
        if (newDate < admissionDateStr) {
          conflictDetails.push({ message: `Bệnh nhân chưa vào viện vào ngày này (Vào viện: ${formatDate(admissionDateStr)}).`, level: 1 });
        } else if (newDate === admissionDateStr) {
          const admissionMin = getLocalTimeMinutes(currentPatient.admissionDate);
          if (admissionMin !== null && startMin < admissionMin) {
            const timeStr = minutesToTimeString(admissionMin);
            conflictDetails.push({ 
              message: `Lịch trình bắt đầu lúc ${newStart} trước giờ bệnh nhân vào viện (${timeStr} ngày ${formatDate(admissionDateStr)}).`, 
              level: 1 
            });
            conflictUntilMin = Math.max(conflictUntilMin || 0, admissionMin);
          }
        }
      }

      // Check discharge date & time
      if (currentPatient.dischargeDate) {
        const dischargeDateStr = getLocalDateString(currentPatient.dischargeDate);
        if (newDate > dischargeDateStr) {
          conflictDetails.push({ message: `Bệnh nhân đã ra viện vào ngày này (Ra viện: ${formatDate(dischargeDateStr)}).`, level: 1 });
        } else if (newDate === dischargeDateStr) {
          const dischargeMin = getLocalTimeMinutes(currentPatient.dischargeDate);
          if (dischargeMin !== null && endMin > dischargeMin) {
            const timeStr = minutesToTimeString(dischargeMin);
            conflictDetails.push({ message: `Lịch trình thực hiện đến ${newEnd} sau giờ bệnh nhân ra viện (${timeStr} ngày ${formatDate(dischargeDateStr)}).`, level: 1 });
          }
        }
      }
    }
  }
  
  // Kiểm tra giờ hoạt động của bệnh viện (7h-18h)
  const workdayStartMin = BUSINESS_HOURS.start * 60;
  const workdayEndMin = BUSINESS_HOURS.end * 60;
  const isOvertime = startMin < workdayStartMin || endMin > workdayEndMin;

  if (isOvertime) {
    conflictDetails.push({ message: `Ngoài giờ làm việc của bệnh viện (${BUSINESS_HOURS.start}h - ${BUSINESS_HOURS.end}h).`, level: 2 });
  }

  // Kiểm tra giờ hành chính (7h30-11h30, 13h30-17h30)
  const isOutsideOfficeHours = !isInsideOfficeHours(startMin, endMin);

  if (isOutsideOfficeHours) {
    conflictDetails.push({ message: `Thực hiện lịch trình ngoài giờ hành chính (7:30-11:30 hoặc 13:30-17:30).`, level: 2 });
  }

  const isTimeOnlySupportDept = isTimeOnlySupportProcedure(currentProc, newApptData?.deptId);

  const isUnassignedSupportPending = !staffId || staffId === 'temp'
    ? isTimeOnlySupportDept
    : false;

  if (!staffId || staffId === 'temp') {
    if (!staffId && !isUnassignedSupportPending) {
      conflictDetails.push({ message: `Chưa chọn người thực hiện.`, level: 1 });
    }
  } else if (staff) {
    if (isStaffResignedOnDate(staff, newDate)) {
      conflictDetails.push({ 
        message: `${getRoleLabel(staff.role)} ${staff.name} đã nghỉ việc từ ngày ${formatDate(staff.resignationDate || '')}. Không thể chỉ định.`, 
        level: 1 
      });
    } else if (procedureId && !staff.mainCapabilityIds?.includes(procedureId)) {
      conflictDetails.push({ message: `${getRoleLabel(staff.role)} ${staff.name} không có chuyên môn thực hiện chính lịch trình này.`, level: 1 });
    }
  }

  // Check if assistants are required but not specified
  if (currentProc) {
    let option = currentProc.durationOptions?.find(o => o.id === newApptData?.selectedDurationOptionId);
    if (!option && (!newApptData?.selectedDurationOptionId || newApptData?.selectedDurationOptionId === 'default')) {
      option = currentProc.durationOptions?.find(o => o.isDefault);
    }
    const allowSame = newApptData?.allowSameAssistant !== undefined 
      ? newApptData.allowSameAssistant 
      : (option?.allowSameAssistant !== undefined ? option.allowSameAssistant : (currentProc.allowSameAssistant || false));

    const asst1EndVal = (newApptData?.asst1BusyEnd !== undefined && newApptData?.asst1BusyEnd !== null)
      ? newApptData.asst1BusyEnd 
      : (option?.asst1BusyEnd !== undefined && option?.asst1BusyEnd !== null 
          ? option.asst1BusyEnd 
          : (currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes ?? 0));
      
    const asst2EndVal = (newApptData?.asst2BusyEnd !== undefined && newApptData?.asst2BusyEnd !== null)
      ? newApptData.asst2BusyEnd 
      : (option?.asst2BusyEnd !== undefined && option?.asst2BusyEnd !== null 
          ? option.asst2BusyEnd 
          : (currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes ?? 0));

    const hasAsst1Config = newApptData?.needsAssistant1 !== undefined 
      ? newApptData.needsAssistant1 
      : (asst1EndVal > 0);
    const hasAsst2Config = newApptData?.needsAssistant2 !== undefined 
      ? newApptData.needsAssistant2 
      : (asst2EndVal > 0);

    if (!isUnassignedSupportPending) {
      if (hasAsst1Config && !assistant1Id) {
        conflictDetails.push({ message: `Chưa chọn người phụ 1 cho lịch trình này.`, level: 1 });
      }
      if (hasAsst2Config && !assistant2Id && !allowSame) {
        conflictDetails.push({ message: `Chưa chọn người phụ 2 cho lịch trình này.`, level: 1 });
      }
    }

    if (!allowSame && assistant1Id && assistant2Id && assistant1Id === assistant2Id) {
      conflictDetails.push({ message: `Người phụ 1 và Người phụ 2 không được là cùng một người đối với phương án thời lượng này.`, level: 1 });
    }

    if (staffId && staffId !== 'temp' && assistant1Id && staffId === assistant1Id) {
      conflictDetails.push({ message: `Người thực hiện chính và Người phụ 1 không được là cùng một người.`, level: 1 });
    }
    if (staffId && staffId !== 'temp' && assistant2Id && staffId === assistant2Id) {
      conflictDetails.push({ message: `Người thực hiện chính và Người phụ 2 không được là cùng một người.`, level: 1 });
    }
  }

  if (assistant1Id) {
    const a1 = getStaffFromCache(staffList, assistant1Id);
    if (a1) {
      if (isStaffResignedOnDate(a1, newDate)) {
        conflictDetails.push({ message: `Người phụ 1 (${getRoleLabel(a1.role)} ${a1.name}) đã nghỉ việc từ ngày ${formatDate(a1.resignationDate || '')}.`, level: 1 });
      } else if (procedureId && !a1.assistantCapabilityIds?.includes(procedureId)) {
        conflictDetails.push({ message: `Người phụ 1 (${getRoleLabel(a1.role)} ${a1.name}) không có chuyên môn phụ lịch trình này.`, level: 1 });
      }
    }
  }

  if (assistant2Id) {
    const a2 = getStaffFromCache(staffList, assistant2Id);
    if (a2) {
      if (isStaffResignedOnDate(a2, newDate)) {
        conflictDetails.push({ message: `Người phụ 2 (${getRoleLabel(a2.role)} ${a2.name}) đã nghỉ việc từ ngày ${formatDate(a2.resignationDate || '')}.`, level: 1 });
      } else if (procedureId && !a2.assistantCapabilityIds?.includes(procedureId)) {
        conflictDetails.push({ message: `Người phụ 2 (${getRoleLabel(a2.role)} ${a2.name}) không có chuyên môn phụ lịch trình này.`, level: 1 });
      }
    }
  }

  const checkStaffAttendance = (id: string, name: string, role: string) => {
    const sMember = getStaffFromCache(staffList, id);
    const deptId = sMember?.deptId || currentProc?.deptId;
    const isHoliday = attendanceRecords.some(r => (r.staffId === `holiday_dept_${deptId}` || r.staffId === `holiday_${deptId}`) && r.date === newDate && r.status === AttendanceStatus.OFF_FULL);

    if (isHoliday) {
      const attendance = attendanceRecords.find(r => r.staffId === id && r.date === newDate);
      if (!attendance || attendance.status !== AttendanceStatus.DUTY) {
        conflictDetails.push({ message: `Ngày nghỉ toàn khoa - ${name} không trực`, level: 1 });
      }
    } else {
      const attendance = attendanceRecords.find(r => r.staffId === id && r.date === newDate);
      if (attendance) {
        const shift1 = OFFICE_SHIFTS[0];
        const shift2 = OFFICE_SHIFTS[1];
        const morningEndMin = timeStringToMinutes(shift1.end);
        const afternoonStartMin = timeStringToMinutes(shift2.start);

        if (attendance.status === AttendanceStatus.OFF_FULL) {
          conflictDetails.push({ message: `${name} nghỉ cả ngày`, level: 1 });
        } else if (attendance.status === AttendanceStatus.OFF_MORNING) {
          const shift1 = OFFICE_SHIFTS[0];
          const shift1Start = timeStringToMinutes(shift1.start);
          const shift1End = timeStringToMinutes(shift1.end);
          if (Math.max(startMin, shift1Start) < Math.min(endMin, shift1End)) {
            conflictDetails.push({ message: `${name} nghỉ sáng`, level: 1 });
          }
        } else if (attendance.status === AttendanceStatus.OFF_AFTERNOON) {
          const shift2 = OFFICE_SHIFTS[1];
          const shift2Start = timeStringToMinutes(shift2.start);
          const shift2End = timeStringToMinutes(shift2.end);
          if (Math.max(startMin, shift2Start) < Math.min(endMin, shift2End)) {
            conflictDetails.push({ message: `${name} nghỉ chiều`, level: 1 });
          }
        }
      }
    }
  };

  const checkedAttendanceStaffIds = new Set<string>();
  if (staff) {
    checkedAttendanceStaffIds.add(staff.id);
    checkStaffAttendance(staff.id, staff.name, staff.role);
  }
  if (assistant1Id && !checkedAttendanceStaffIds.has(assistant1Id)) {
    checkedAttendanceStaffIds.add(assistant1Id);
    const a1 = getStaffFromCache(staffList, assistant1Id);
    if (a1) checkStaffAttendance(a1.id, a1.name, a1.role);
  }
  if (assistant2Id && !checkedAttendanceStaffIds.has(assistant2Id)) {
    checkedAttendanceStaffIds.add(assistant2Id);
    const a2 = getStaffFromCache(staffList, assistant2Id);
    if (a2) checkStaffAttendance(a2.id, a2.name, a2.role);
  }

  // Machine conflict check (skipped for XN, PHCN, CĐHA — synced by time only, no performer/machine)
  let assignedMachineId: string | undefined = isTimeOnlySupportDept ? undefined : newApptData?.assignedMachineId;
  
  const dayAppointments = getDayAppointmentsFromCache(existingAppointments, newDate);

  if (currentProc?.requireMachine && !isTimeOnlySupportDept) {
    if (currentProc.availableMachines?.length) {
      const capacity = currentProc.machineCapacity || 1;
    
      // If a specific machine is requested (from UI), check only that machine
      if (assignedMachineId) {
         if (!currentProc.availableMachines.includes(assignedMachineId)) {
            conflictDetails.push({ message: `Máy ${assignedMachineId} không phù hợp cho lịch trình này.`, level: 1 });
         }

         const machineApps = dayAppointments.filter(appt => 
            appt.id !== excludeAppointmentId && 
            appt.assignedMachineId === assignedMachineId
         );

         if (capacity > 1) {
            // Count concurrent appointments (any overlap within this interval)
            const overlappingCount = machineApps.filter(appt => {
               const apptStart = timeStringToMinutes(appt.startTime);
               const apptEnd = timeStringToMinutes(appt.endTime);
               return Math.max(startMin, apptStart) < Math.min(endMin, apptEnd);
            }).length;

            if (overlappingCount >= capacity) {
               conflictDetails.push({ message: `Máy ${assignedMachineId} đã đầy (${overlappingCount}/${capacity} BN)`, level: 1 });
            }
         } else {
            // Capacity = 1: Any overlap is a conflict
            const overlappingAppt = machineApps.find(appt => {
               const apptStart = timeStringToMinutes(appt.startTime);
               const apptEnd = timeStringToMinutes(appt.endTime);
               return Math.max(startMin, apptStart) < Math.min(endMin, apptEnd);
            });

            if (overlappingAppt) {
               const otherPatient = getPatientFromCache(patients, overlappingAppt.patientId);
               conflictDetails.push({ message: `Máy ${assignedMachineId} bận - BN "${otherPatient?.name || 'khác'}"`, level: 1 });
               const mApptEnd = timeStringToMinutes(overlappingAppt.endTime);
               conflictUntilMin = Math.max(conflictUntilMin || 0, mApptEnd);
            }
         }
      } else {
         // Auto-assign logic (if no machine selected yet)
         // Find a machine that fits - Prefer least busy machines for the day
         let bestMachine: string | undefined;
         let minTotalAppts = Infinity;

         for (const machineCode of currentProc.availableMachines) {
            const machineApps = dayAppointments.filter(appt => 
               appt.id !== excludeAppointmentId && 
               appt.assignedMachineId === machineCode
            );

            let hasSpaceAtTime = false;
            if (capacity > 1) {
               const overlappingCount = machineApps.filter(appt => {
                  const apptStart = timeStringToMinutes(appt.startTime);
                  const apptEnd = timeStringToMinutes(appt.endTime);
                  return Math.max(startMin, apptStart) < Math.min(endMin, apptEnd);
               }).length;
               if (overlappingCount < capacity) hasSpaceAtTime = true;
            } else {
               const hasOverlap = machineApps.some(appt => {
                  const apptStart = timeStringToMinutes(appt.startTime);
                  const apptEnd = timeStringToMinutes(appt.endTime);
                  return Math.max(startMin, apptStart) < Math.min(endMin, apptEnd);
               });
               if (!hasOverlap) hasSpaceAtTime = true;
            }

            if (hasSpaceAtTime) {
               const totalApptsCount = machineApps.length;
               if (totalApptsCount < minTotalAppts) {
                  minTotalAppts = totalApptsCount;
                  bestMachine = machineCode;
                  if (totalApptsCount === 0) break; // Found an empty machine
               }
            }
         }

         if (bestMachine) {
            assignedMachineId = bestMachine;
         } else {
            conflictDetails.push({ message: `Hết máy thực hiện (Tất cả máy thuộc loại này đều đã đầy hoặc không phù hợp khung giờ).`, level: 1 });
         }
      }
    } else {
      conflictDetails.push({ message: `Lịch trình yêu cầu máy nhưng chưa có máy nào được cấu hình.`, level: 1 });
    }
  }

  if (isPreRequisiteProcedure(currentProc) && patientId) {
    // 1. Check for existing explicit blocking procedure in the same department
    if (currentProc?.isPreRequisite) {
      const existingBlockingInDept = dayAppointments.find(appt => {
        if (appt.id === excludeAppointmentId || appt.patientId !== patientId) return false;
        const apptProc = getProcFromCache(procedures, appt.procedureId);
        return apptProc?.deptId === currentProc.deptId && apptProc?.isPreRequisite;
      });

      if (existingBlockingInDept) {
        const proc = getProcFromCache(procedures, existingBlockingInDept.procedureId);
        conflictDetails.push({ message: `Bệnh nhân đã có lịch trình chặn trước "${proc?.name}" thuộc khoa này. Mỗi bệnh nhân chỉ được tối đa 1 lịch trình chặn trước/khoa trong ngày.`, level: 1 });
      }
    }

    // 2. Check if this blocking procedure is placed after any non-independent real procedure in the same department
    const hasPriorInDept = dayAppointments.some(appt => {
      if (appt.id === excludeAppointmentId || appt.patientId !== patientId) return false;
      const apptProc = getProcFromCache(procedures, appt.procedureId);
      if (
        apptProc?.deptId !== currentProc?.deptId ||
        apptProc?.isIndependent ||
        isTimeOnlySupportProcedure(apptProc, appt.deptId) ||
        isExamLikeProcedure(apptProc)
      ) return false;
      const apptStart = timeStringToMinutes(appt.startTime);
      return apptStart < startMin;
    });

    if (hasPriorInDept) {
      conflictDetails.push({ message: `Lịch trình chặn trước này bắt buộc phải là lịch trình đầu tiên của khoa ${DEPARTMENTS.find(d => d.id === currentProc?.deptId)?.name || ''} trong ngày.`, level: 1 });
    }
  }

  if (currentProc?.isPostRequisite && patientId) {
    const hasSubsequentInDept = dayAppointments.some(appt => {
      if (appt.id === excludeAppointmentId || appt.patientId !== patientId) return false;
      const apptProc = getProcFromCache(procedures, appt.procedureId);
      if (apptProc?.deptId !== currentProc.deptId || apptProc?.isIndependent || isTimeOnlySupportProcedure(apptProc, appt.deptId)) return false;
      const apptStart = timeStringToMinutes(appt.startTime);
      return apptStart > startMin;
    });
    if (hasSubsequentInDept) {
      conflictDetails.push({ message: `Lịch trình này bắt buộc phải thực hiện sau cùng trong khoa.`, level: 1 });
    }
  }

  for (const appt of dayAppointments) {
    if (appt.id === excludeAppointmentId) continue;

    const apptStart = timeStringToMinutes(appt.startTime);
    let apptEnd = timeStringToMinutes(appt.endTime);
    const apptProc = getProcFromCache(procedures, appt.procedureId);
    if (apptStart > apptEnd) {
      const duration = apptProc?.durationMinutes || 25;
      apptEnd = apptStart + duration;
    }

    const isApptSupport = isTimeOnlySupportProcedure(apptProc, appt.deptId);
    const isEitherSupport = isTimeOnlySupportDept || isApptSupport;
    const isBothLab =
      isLabProcedure(currentProc, newApptData?.deptId) &&
      isLabProcedure(apptProc, appt.deptId);

    if (patientId && appt.patientId === patientId) {
      // Cảnh báo nếu chỉ định cùng một lịch trình 2 lần trong ngày
      if (appt.procedureId === procedureId) {
        conflictDetails.push({ message: `Bệnh nhân đã có lịch trình "${apptProc?.name}" vào lúc ${appt.startTime}.`, level: 1 });
      }

      // Quy tắc trùng giờ trên bệnh nhân:
      // - Thủ thuật khoa lâm sàng TRÙNG với Xét nghiệm / CĐHA / PHCN => PHẢI cảnh báo (level 1) và tìm giờ trống tránh.
      //   (Áp dụng cả khi danh mục XN/CĐHA từng gắn isIndependent: true trong dữ liệu cũ.)
      // - Chỉ bỏ qua trùng giờ khi cùng là Xét nghiệm (isBothLab - lấy mẫu cùng lượt),
      //   hoặc khi 1 bên là thủ thuật độc lập ngoài 3 khoa trên (ví dụ Sắc thuốc).
      const shouldSkipForIndependent =
        !isTimeOnlySupportDept &&
        !isApptSupport &&
        Boolean(currentProc?.isIndependent) !== Boolean(apptProc?.isIndependent);

      if (!isBothLab && !shouldSkipForIndependent) {
        const currentRest = newApptData?.restMinutes ?? currentProc?.restMinutes ?? 0;
        const apptRest = appt.restMinutes ?? apptProc?.restMinutes ?? 0;
        
        const currentPatientEnd = endMin + currentRest;
        const apptPatientEnd = apptEnd + apptRest;

        // Quy tắc: 2 thủ thuật trên cùng bệnh nhân không được trùng hoặc gối đầu tại cùng một phút
        // Ví dụ: Thủy châm từ 14h00 - 14h25 thì thủ thuật tiếp theo chỉ có thể bắt đầu từ 14h26 (không được bắt đầu lúc 14h25)
        if (Math.max(startMin, apptStart) <= Math.min(currentPatientEnd, apptPatientEnd)) {
          conflictUntilMin = Math.max(conflictUntilMin || 0, apptPatientEnd + 1);
          if (Math.max(startMin, apptStart) <= Math.min(endMin, apptEnd)) {
            if (startMin === apptEnd) {
              const nextAllowedMin = apptPatientEnd + 1;
              conflictDetails.push({ 
                message: `BN vừa xong "${apptProc?.name}" (${appt.endTime}). Lịch tiếp từ ${minutesToTimeString(nextAllowedMin)} (cần cách ≥ 1p).`, 
                level: 1 
              });
            } else if (endMin === apptStart) {
              conflictDetails.push({ 
                message: `Kết thúc (${newEnd}) trùng bắt đầu "${apptProc?.name}" (${appt.startTime}). Cần cách ≥ 1p.`, 
                level: 1 
              });
            } else {
              conflictDetails.push({ 
                message: `BN đang có lịch "${apptProc?.name}" (${appt.startTime}-${appt.endTime}).`, 
                level: 1 
              });
            }
          } else if (apptRest > 0 && startMin >= apptEnd && startMin <= apptPatientEnd) {
            conflictDetails.push({ 
              message: `BN đang nghỉ sau "${apptProc?.name}" (đến ${minutesToTimeString(apptPatientEnd)}). Tiếp từ ${minutesToTimeString(apptPatientEnd + 1)}.`, 
              level: 1 
            });
          } else if (currentRest > 0 && apptStart >= endMin && apptStart <= currentPatientEnd) {
            conflictDetails.push({ 
              message: `Giờ nghỉ (đến ${minutesToTimeString(currentPatientEnd)}) trùng "${apptProc?.name}".`, 
              level: 1 
            });
          } else if (apptRest > 0 || currentRest > 0) {
            conflictDetails.push({ 
              message: `Trùng giờ nghỉ với "${apptProc?.name}".`, 
              level: 1 
            });
          } else {
            conflictDetails.push({ 
              message: `BN có lịch "${apptProc?.name}" (${appt.startTime}-${appt.endTime}). Tiếp từ ${minutesToTimeString(apptPatientEnd + 1)}.`, 
              level: 1 
            });
          }
        }
      }
      
      if (!isEitherSupport && !currentProc?.isIndependent && !apptProc?.isIndependent && apptProc?.deptId === currentProc?.deptId) {
        if (!isExamLikeProcedure(currentProc) && isPreRequisiteProcedure(apptProc) && startMin < apptStart) {
          conflictDetails.push({ message: `Khoa có lịch chặn trước "${apptProc?.name}" (${appt.startTime}), phải làm sau.`, level: 1 });
        }

        if (apptProc?.isPostRequisite && startMin > apptStart) {
          conflictDetails.push({ message: `Khoa có "${apptProc?.name}" bắt buộc làm sau cùng.`, level: 1 });
        }
      }
    }

    if (isEitherSupport) continue;

    const checkedStaffIdsInAppt = new Set<string>();

    const effectiveStaffId = (staffId && staffId !== 'temp') ? staffId : (newApptData?.staffId && newApptData.staffId !== 'temp' ? newApptData.staffId : '');
    const effectiveAsst1Id = assistant1Id !== undefined ? (assistant1Id || undefined) : (newApptData?.assistant1Id || undefined);
    const allowSame = newApptData?.allowSameAssistant !== undefined 
      ? newApptData.allowSameAssistant 
      : (currentProc?.durationOptions?.find(o => o.id === newApptData?.selectedDurationOptionId)?.allowSameAssistant ?? currentProc?.allowSameAssistant ?? false);
    const effectiveAsst2Id = assistant2Id !== undefined 
      ? (assistant2Id || undefined) 
      : (allowSame && effectiveAsst1Id ? effectiveAsst1Id : (newApptData?.assistant2Id || undefined));

    const checkPersonConflictWithOtherAppt = (personId: string, label: string) => {
      if (!personId || personId === 'temp' || checkedStaffIdsInAppt.has(personId)) return;
      checkedStaffIdsInAppt.add(personId);

      const currentApptData: Partial<Appointment> = {
        ...newApptData,
        startTime: newStart,
        endTime: newEnd,
        staffId: effectiveStaffId,
        assistant1Id: effectiveAsst1Id,
        assistant2Id: effectiveAsst2Id,
      };

      const currentIntervals = getStaffBusyIntervalsInAppointment(currentProc, personId, startMin, currentApptData);
      const apptIntervals = getStaffBusyIntervalsInAppointment(apptProc, personId, apptStart, appt);

      if (currentIntervals.length > 0 && apptIntervals.length > 0) {
        for (const cInt of currentIntervals) {
          for (const aInt of apptIntervals) {
            // From 2026-09-05 onwards, consecutive procedures for the same staff must not touch exact boundaries (e.g. if 7h30-7h36, next can only start at 7h37).
            const isFromSept5 = newDate >= '2026-09-05';
            const isOverlap = isFromSept5
              ? Math.max(cInt.start, aInt.start) <= Math.min(cInt.end, aInt.end)
              : Math.max(cInt.start, aInt.start) < Math.min(cInt.end, aInt.end);
            if (isOverlap) {
              const otherPatient = getPatientFromCache(patients, appt.patientId);
              conflictDetails.push({ 
                message: `${label} bận "${apptProc?.name || 'khác'}" - BN "${otherPatient?.name || 'khác'}" (${minutesToTimeString(aInt.start)}-${minutesToTimeString(aInt.end)})`, 
                level: 1 
              });
              const offset = Math.max(0, cInt.start - startMin);
              const resolvedMin = (isFromSept5 ? aInt.end + 1 : aInt.end) - offset;
              if (resolvedMin > startMin) {
                conflictUntilMin = Math.max(conflictUntilMin || 0, resolvedMin);
              }
              return;
            }
          }
        }
      }
    };

    if (effectiveStaffId && effectiveStaffId !== 'temp') {
      checkPersonConflictWithOtherAppt(effectiveStaffId, 'NS chính');
    }
    if (effectiveAsst1Id && effectiveAsst2Id && effectiveAsst1Id === effectiveAsst2Id) {
      checkPersonConflictWithOtherAppt(effectiveAsst1Id, 'Phụ 1 & 2');
    } else {
      if (effectiveAsst1Id) checkPersonConflictWithOtherAppt(effectiveAsst1Id, 'Phụ 1');
      if (effectiveAsst2Id) checkPersonConflictWithOtherAppt(effectiveAsst2Id, 'Phụ 2');
    }
  }

  // Check doctor exam busy blocks (separate from patient appointments; weekend markers never block)
  // Only warn when a doctor exam conflicts with a real procedure — exam-vs-exam NEVER warns.
  const effectiveExamBlocks = doctorExamBlocks !== undefined ? doctorExamBlocks : globalDoctorExamBlocks;
  if (effectiveExamBlocks.length > 0 && !isExamLikeProcedure(currentProc) && !isTimeOnlySupportProcedure(currentProc, newApptData?.deptId)) {
    const blockingExamBlocks = effectiveExamBlocks.filter(
      b => b && b.isBusyBlocking && b.date === newDate
    );
    if (blockingExamBlocks.length > 0) {
      // 1) Prerequisite & post-requisite rules:
      //    - ADMISSION & DAILY act as "chặn trước" (procedures must start after the exam ends)
      //    - DISCHARGE (RV) acts as "chặn sau" (procedures must finish before the discharge exam starts)
      // for non-independent procedures of the SAME patient in the SAME department.
      if (patientId && patientId !== 'temp_p' && !currentProc?.isIndependent) {
        const procDeptIdForExam = currentProc?.deptId || newApptData?.deptId || '';
        const prereqBlocks = blockingExamBlocks.filter(
          b =>
            b.patientId === patientId &&
            (b.examKind === 'ADMISSION' || b.examKind === 'DAILY') &&
            (!procDeptIdForExam || b.deptId === procDeptIdForExam)
        );
        for (const block of prereqBlocks) {
          const bStart = timeStringToMinutes(block.startTime);
          const bEnd = timeStringToMinutes(block.endTime);
          if (bEnd <= bStart) continue;
          if (startMin <= bEnd) {
            const kindLabel = getDoctorExamKindLabel(block.examKind);
            conflictDetails.push({
              message: `Khoa có lịch chặn trước (${kindLabel} ${block.startTime}-${block.endTime}), thủ thuật phải thực hiện sau.`,
              level: 1,
            });
            conflictUntilMin = Math.max(conflictUntilMin || 0, bEnd + 1);
          }
        }

        const postreqBlocks = blockingExamBlocks.filter(
          b =>
            b.patientId === patientId &&
            b.examKind === 'DISCHARGE' &&
            (!procDeptIdForExam || b.deptId === procDeptIdForExam)
        );
        for (const block of postreqBlocks) {
          const bStart = timeStringToMinutes(block.startTime);
          const bEnd = timeStringToMinutes(block.endTime);
          if (bEnd <= bStart) continue;
          if (endMin >= bStart) {
            const kindLabel = getDoctorExamKindLabel(block.examKind);
            conflictDetails.push({
              message: `Khoa có lịch chặn sau (${kindLabel} ${block.startTime}-${block.endTime}), thủ thuật phải xong trước.`,
              level: 1,
            });
          }
        }
      }

      // 2) Doctor busy conflict check (ADMISSION 3p, DAILY 3p, DISCHARGE 2p, HEAD_REVIEW 1p)
      const effectiveStaffId = (staffId && staffId !== 'temp') ? staffId : (newApptData?.staffId && newApptData.staffId !== 'temp' ? newApptData.staffId : '');
      const effectiveAsst1Id = assistant1Id !== undefined ? (assistant1Id || undefined) : (newApptData?.assistant1Id || undefined);
      const allowSameExam = newApptData?.allowSameAssistant !== undefined
        ? newApptData.allowSameAssistant
        : (currentProc?.durationOptions?.find(o => o.id === newApptData?.selectedDurationOptionId)?.allowSameAssistant ?? currentProc?.allowSameAssistant ?? false);
      const effectiveAsst2Id = assistant2Id !== undefined
        ? (assistant2Id || undefined)
        : (allowSameExam && effectiveAsst1Id ? effectiveAsst1Id : (newApptData?.assistant2Id || undefined));

      const currentExamCheckAppt: Partial<Appointment> = {
        ...newApptData,
        startTime: newStart,
        endTime: newEnd,
        staffId: effectiveStaffId,
        assistant1Id: effectiveAsst1Id,
        assistant2Id: effectiveAsst2Id,
      };
      const isFromSept5 = newDate >= '2026-09-05';

      const checkPersonAgainstExamBlocks = (personId: string, label: string) => {
        if (!personId || personId === 'temp') return;
        const personBlocks = blockingExamBlocks.filter(b => b.staffId === personId);
        if (personBlocks.length === 0) return;
        const currentIntervals = getStaffBusyIntervalsInAppointment(currentProc, personId, startMin, currentExamCheckAppt);
        if (currentIntervals.length === 0) return;

        for (const block of personBlocks) {
          const bStart = timeStringToMinutes(block.startTime);
          const bEnd = timeStringToMinutes(block.endTime);
          if (bEnd <= bStart) continue;
          for (const cInt of currentIntervals) {
            const isOverlap = isFromSept5
              ? Math.max(cInt.start, bStart) <= Math.min(cInt.end, bEnd)
              : Math.max(cInt.start, bStart) < Math.min(cInt.end, bEnd);
            if (isOverlap) {
              const kindLabel = getDoctorExamKindLabel(block.examKind);
              conflictDetails.push({
                message: `${label} bận ${kindLabel} — BN "${block.patientName || 'khác'}" (${block.startTime}-${block.endTime})`,
                level: 1,
              });
              const offset = Math.max(0, cInt.start - startMin);
              const resolvedMin = (isFromSept5 ? bEnd + 1 : bEnd) - offset;
              if (resolvedMin > startMin) {
                conflictUntilMin = Math.max(conflictUntilMin || 0, resolvedMin);
              }
              break;
            }
          }
        }
      };

      const checkedExamStaff = new Set<string>();
      if (effectiveStaffId && effectiveStaffId !== 'temp') {
        checkedExamStaff.add(effectiveStaffId);
        checkPersonAgainstExamBlocks(effectiveStaffId, 'NS chính');
      }
      if (effectiveAsst1Id && effectiveAsst2Id && effectiveAsst1Id === effectiveAsst2Id) {
        if (!checkedExamStaff.has(effectiveAsst1Id)) {
          checkedExamStaff.add(effectiveAsst1Id);
          checkPersonAgainstExamBlocks(effectiveAsst1Id, 'Phụ 1 & 2');
        }
      } else {
        if (effectiveAsst1Id && !checkedExamStaff.has(effectiveAsst1Id)) {
          checkedExamStaff.add(effectiveAsst1Id);
          checkPersonAgainstExamBlocks(effectiveAsst1Id, 'Phụ 1');
        }
        if (effectiveAsst2Id && !checkedExamStaff.has(effectiveAsst2Id)) {
          checkedExamStaff.add(effectiveAsst2Id);
          checkPersonAgainstExamBlocks(effectiveAsst2Id, 'Phụ 2');
        }
      }
    }
  }

  // Filter unique conflict messages
  const uniqueConflicts = Array.from(new Map(conflictDetails.map(item => [item.message, item])).values());

  const hasScheduleConflict = uniqueConflicts.some(c => 
    c.level === 1 && 
    !c.message.toLowerCase().includes("chưa chọn")
  );

  return { 
    hasConflict: hasScheduleConflict, 
    reason: uniqueConflicts.length > 0 ? uniqueConflicts[0].message : null, 
    conflictDetails: uniqueConflicts, 
    assignedMachineId, 
    isOvertime,
    isOutsideOfficeHours,
    conflictUntilMin
  };
};

export const findAvailableStaffForSlot = (
    date: string,
    startTime: string,
    endTime: string,
    procedureId: string,
    appointments: Appointment[],
    staffList: Staff[],
    attendanceRecords: AttendanceRecord[],
    procedures: Procedure[],
    patients: Patient[],
    preferredStaffId?: string
): string | null => {
    const eligibleStaff = staffList.filter(s => s.mainCapabilityIds?.includes(procedureId));
    
    // Thử ưu tiên nhân sự cũ trước
    if (preferredStaffId) {
        const preferred = eligibleStaff.find(s => s.id === preferredStaffId);
        if (preferred) {
            const conflict = checkConflict(startTime, endTime, date, preferred.id, 'temp_p', appointments, staffList, procedures, attendanceRecords, patients, procedureId);
            if (!conflict.hasConflict) return preferred.id;
        }
    }

    // Nếu không, tìm nhân sự khác đang rảnh
    for (const staff of eligibleStaff) {
        const conflict = checkConflict(startTime, endTime, date, staff.id, 'temp_p', appointments, staffList, procedures, attendanceRecords, patients, procedureId);
        if (!conflict.hasConflict) return staff.id;
    }

    return null;
};

export const addMinutesToTime = (time: string, minutesToAdd: number): string => {
  const minutes = timeStringToMinutes(time);
  return minutesToTimeString(minutes + minutesToAdd);
};

export const findAvailableSlot = (
    date: string,
    procedure: Procedure,
    staffId: string,
    patientId: string | undefined,
    appointments: Appointment[],
    staffList: Staff[],
    procedures: Procedure[],
    attendanceRecords: AttendanceRecord[],
    patients: Patient[],
    assistant1Id?: string | null,
    assistant2Id?: string | null,
    excludeAppointmentId?: string,
    newApptData?: Partial<Appointment>
): { startTime: string; endTime: string; reason?: string } | null => {
    let firstConflictReason: string | undefined;

    // Determine duration based on newApptData or fall back to procedure default
    let duration = procedure.durationMinutes;
    if (newApptData) {
      if (newApptData.selectedDurationOptionId && newApptData.selectedDurationOptionId !== 'default') {
        const opt = procedure.durationOptions?.find(o => o.id === newApptData.selectedDurationOptionId);
        if (opt) {
          duration = opt.durationMinutes;
        }
      } else if (newApptData.id && newApptData.startTime && newApptData.endTime) {
        duration = timeStringToMinutes(newApptData.endTime) - timeStringToMinutes(newApptData.startTime);
      }
    }
    if (duration <= 0) {
      duration = procedure.durationMinutes || 25;
    }

    // Chỉ xếp vào giờ hành chính
    for (const shift of OFFICE_SHIFTS) {
      let currentMin = timeStringToMinutes(shift.start);
      const shiftEndLimit = timeStringToMinutes(shift.end);
      
      // If patient was admitted on this date, don't start before admission time
      if (patientId && patients && patients.length > 0) {
        const currentPat = getPatientFromCache(patients, patientId);
        if (currentPat?.admissionDate) {
          const admDate = getLocalDateString(currentPat.admissionDate);
          if (date === admDate) {
            const admMin = getLocalTimeMinutes(currentPat.admissionDate);
            if (admMin !== null && admMin > currentMin) {
              currentMin = admMin;
            }
          }
        }
      }

      while (currentMin + duration <= shiftEndLimit) {
          const start = minutesToTimeString(currentMin);
          const end = minutesToTimeString(currentMin + duration);
          const res = checkConflict(
              start, 
              end, 
              date, 
              staffId, 
              patientId, 
              appointments, 
              staffList, 
              procedures, 
              attendanceRecords, 
              patients, 
              procedure.id, 
              excludeAppointmentId, 
              assistant1Id, 
              assistant2Id, 
              {
                  ...newApptData,
                  startTime: start,
                  endTime: end,
                  staffId,
                  assistant1Id: assistant1Id ?? undefined,
                  assistant2Id: assistant2Id ?? undefined
              }
          );
          if (!res.hasConflict) return { startTime: start, endTime: end };
          
          if (!firstConflictReason && res.conflictDetails.length > 0) {
              const level1Conflict = res.conflictDetails.find(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
              if (level1Conflict) firstConflictReason = level1Conflict.message;
          }
          if (res.conflictUntilMin && res.conflictUntilMin > currentMin) {
              currentMin = res.conflictUntilMin;
          } else {
              currentMin += 1;
          }
      }
    }

    return firstConflictReason ? { startTime: '', endTime: '', reason: firstConflictReason } : null;
};

export const getAvailableTimeBlocks = (
    date: string,
    procedure: Procedure,
    staffId: string,
    patientId: string | undefined,
    appointments: Appointment[],
    staffList: Staff[],
    procedures: Procedure[],
    attendanceRecords: AttendanceRecord[],
    patients: Patient[],
    assistant1Id?: string | null,
    assistant2Id?: string | null,
    excludeAppointmentId?: string,
    newApptData?: Partial<Appointment>
): { blocks: { start: string; end: string }[]; reason: string | null } => {
    const blocks: { start: string; end: string }[] = [];
    let firstConflictReason: string | null = null;

    // Determine duration based on newApptData or fall back to procedure default
    let duration = procedure.durationMinutes;
    let selectedOpt = procedure.durationOptions?.find(o => o.id === newApptData?.selectedDurationOptionId);
    if (!selectedOpt && (!newApptData?.selectedDurationOptionId || newApptData?.selectedDurationOptionId === 'default')) {
      selectedOpt = procedure.durationOptions?.find(o => o.isDefault);
    }
    if (newApptData) {
      if (selectedOpt) {
        duration = selectedOpt.durationMinutes;
      } else if (newApptData.id && newApptData.startTime && newApptData.endTime) {
        duration = timeStringToMinutes(newApptData.endTime) - timeStringToMinutes(newApptData.startTime);
      }
    }
    if (duration <= 0) {
      duration = procedure.durationMinutes || 25;
    }

    for (const shift of OFFICE_SHIFTS) {
        let currentMin = timeStringToMinutes(shift.start);
        const endLimit = timeStringToMinutes(shift.end);

        // If patient was admitted on this date, don't start before admission time
        if (patientId && patients && patients.length > 0) {
          const currentPat = getPatientFromCache(patients, patientId);
          if (currentPat?.admissionDate) {
            const admDate = getLocalDateString(currentPat.admissionDate);
            if (date === admDate) {
              const admMin = getLocalTimeMinutes(currentPat.admissionDate);
              if (admMin !== null && admMin > currentMin) {
                currentMin = admMin;
              }
            }
          }
        }

        let blockStartMin: number | null = null;
        let blockEndMin: number | null = null;

        while (currentMin + duration <= endLimit) {
            const start = minutesToTimeString(currentMin);
            const end = minutesToTimeString(currentMin + duration);
            const res = checkConflict(
                start, 
                end, 
                date, 
                staffId, 
                patientId, 
                appointments, 
                staffList, 
                procedures, 
                attendanceRecords, 
                patients, 
                procedure.id, 
                excludeAppointmentId, 
                assistant1Id, 
                assistant2Id, 
                {
                    ...newApptData,
                    startTime: start,
                    endTime: end,
                    staffId,
                    assistant1Id: assistant1Id ?? undefined,
                    assistant2Id: assistant2Id ?? undefined
                }
            );
            
            const hasRealConflict = res.conflictDetails.some(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
            if (!hasRealConflict) {
                if (blockStartMin === null) {
                    blockStartMin = currentMin;
                }
                blockEndMin = currentMin + duration;
                currentMin += 1;
            } else {
                if (blockStartMin !== null && blockEndMin !== null) {
                    blocks.push({
                        start: minutesToTimeString(blockStartMin),
                        end: minutesToTimeString(blockEndMin)
                    });
                    blockStartMin = null;
                    blockEndMin = null;
                }
                if (!firstConflictReason && res.conflictDetails.length > 0) {
                    const level1Conflict = res.conflictDetails.find(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
                    if (level1Conflict) firstConflictReason = level1Conflict.message;
                }
                if (res.conflictUntilMin && res.conflictUntilMin > currentMin) {
                    currentMin = res.conflictUntilMin;
                    continue;
                }
                currentMin += 1;
            }
        }

        if (blockStartMin !== null && blockEndMin !== null) {
            blocks.push({
                start: minutesToTimeString(blockStartMin),
                end: minutesToTimeString(blockEndMin)
            });
        }
    }

    return { blocks, reason: firstConflictReason };
};

export const getAbbreviation = (name?: string) => {
  if (!name) return '';
  return name
    .split(' ')
    .filter(word => word.length > 0)
    .map(word => word.charAt(0).toUpperCase())
    .join('')
    .substring(0, 3);
};

export const calculateAge = (dob: string): string | number => {
    if (!dob) return '??';
    const birth = new Date(dob);
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
    return age;
};

export const generatePatientCode = (name: string, admissionDateStr: string, deptId: string): string => {
    const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const initials = normalized.split(' ').map(n => n[0]).join('').toUpperCase();
    const d = new Date(admissionDateStr);
    const dateCode = `${d.getDate().toString().padStart(2, '0')}${(d.getMonth() + 1).toString().padStart(2, '0')}${d.getFullYear().toString().substr(-2)}`;
    const deptCode = deptId.replace('dept_', '').toUpperCase().substring(0, 4);
    return `${initials}-${dateCode}-${deptCode}`;
};

export const getDaysInMonth = (month: number, year: number): number => new Date(year, month, 0).getDate();
export const getDayOfWeek = (day: number, month: number, year: number): string => {
  const days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const date = new Date(year, month - 1, day);
  return days[date.getDay()];
};

export const getNext7Days = (): string[] => {
  const days = [];
  const today = new Date();
  for (let i = 0; i < 7; i++) {
    const nextDay = new Date(today);
    nextDay.setDate(today.getDate() + i);
    days.push(nextDay.toISOString().split('T')[0]);
  }
  return days;
};
