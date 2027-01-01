
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Patient, Appointment, Procedure, Staff, AppointmentStatus, PatientStatus, Department, DepartmentType, UserAccount, UserRole, AttendanceRecord, ConflictDetail, AppointmentTemplate, TemplateProcedure, AttendanceStatus, MachineShift, ScheduleSnapshot, DoctorExamBlock } from '../types';
import { Button } from './Button';
import { Search, Plus, Calendar, Clock, User, FileText, Bed, Zap, Monitor, GripVertical, AlertTriangle, Cpu, Info, Copy, Building2, Filter, CheckCircle2, Trash2, Lock, Save, FolderOpen, X, ChevronDown, RefreshCw, Check, Link, Link2, AlertCircle, RotateCcw, Shield, ZoomIn, ZoomOut, History, LogOut, BookmarkCheck, Loader2, StickyNote, Edit3, CalendarDays, Stethoscope } from 'lucide-react';

import { calculateAge, timeStringToMinutes, minutesToPixels, minutesToTimeString, addMinutesToTime, isInsideOfficeHours, checkConflict, getRoleLabel, formatDate, getAbbreviation, getPatientDischargeTag, getDoctorExamAttendanceConflict, getDoctorExamProcedureConflicts, getDoctorExamKindLabel } from '../utils/timeUtils';
import { CopyRangeModal } from './CopyRangeModal';
import { BatchLoadModal, BatchLoadOptions } from './BatchLoadModal';
import { MachineShiftManager } from './MachineShiftManager';
import { TemplateManager } from './TemplateManager';
import { QuickScheduleModal } from './QuickScheduleModal';
import { DateInput } from './DateInput';
import { TimeInput } from './TimeInput';
import { ScheduleHistoryModal } from './ScheduleHistoryModal';
import { StaffTimelineModal } from './StaffTimelineModal';
import { getBaselineAppointments, setSessionBaseline, calculateDeviations, DeviationItem } from '../utils/scheduleHistoryUtils';
import { DEPARTMENTS, OFFICE_SHIFTS } from '../constants';
import { db, doc, collection, setDoc, deleteDoc, writeBatch } from '../utils/dbService';
import { TemplateProcModal } from './TemplateProcModal';
import { extractLocalPartsFromDateTime } from '../utils/doctorExamSyncUtils';


const getLocalDateString = (isoStr: string | null | undefined): string => {
  if (!isoStr) return '';
  if (!isoStr.includes('T')) {
    return isoStr.split(' ')[0] || '';
  }
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) {
    return isoStr.split('T')[0] || '';
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

type SortField = 'NAME' | 'ROOM_BED' | 'ADMISSION';
type SortDirection = 'ASC' | 'DESC';
interface SortConfig { field: SortField; direction: SortDirection }

interface PatientSchedulingProps {
  patients: Patient[];
  currentDept: Department;
  appointments: Appointment[];
  templates: AppointmentTemplate[];
  procedures: Procedure[];
  staff: Staff[];
  attendanceRecords: AttendanceRecord[];
  machineShifts: MachineShift[];
  currentDate: string;
  onChangeDate?: (date: string) => void;
  currentUser: UserAccount;
  onBookAppointment: (patientId: string, appointment?: Appointment) => void;
  onUpdateAppointment: (appointment: Appointment) => void;
  onDeleteAppointment: (apptId: string) => void;
  onCopyToDateRange: (patientId: string, sourceDate: string, startDate: string, endDate: string, selectedApptIds?: string[]) => void;
  onBatchLoadPreviousDay: (options: BatchLoadOptions) => void;
  onUndoBatchLoad: () => void;
  hasUndoData: boolean;
  onRecheckConflicts?: () => void;
  onAddShift: (shift: Omit<MachineShift, 'id'>) => void;
  onUpdateShift: (id: string, shift: Partial<MachineShift>, updateLinkedAppointments: boolean) => void;
  onDeleteShift: (id: string) => void;
  onCleanupShifts: () => void;
  onVerifyAction?: (patientId: string, action: () => void, description?: string) => void;
  scheduleSnapshots?: ScheduleSnapshot[];
  onSaveScheduleSnapshot?: (deptId: string, date: string) => void;
  onUndoAppointmentChange?: (apptId: string, type: 'NEW' | 'MODIFIED' | 'DELETED', originalAppt?: Appointment) => void;
  onUpdateAppointments?: React.Dispatch<React.SetStateAction<Appointment[]>>;
  onUpdateTemplates?: React.Dispatch<React.SetStateAction<AppointmentTemplate[]>>;
  onUpdateStatus?: (patient: Patient, status: PatientStatus, dischargeDate?: string) => Promise<boolean>;
  onUpdatePatient?: (patient: Patient) => Promise<void> | void;
  doctorExamBlocks?: DoctorExamBlock[];
  onOpenDoctorExamSync?: (scope?: 'TREATMENT' | 'DISCHARGE') => void;
}

const PIXELS_PER_MINUTE = 5.0; 
const START_HOUR = 0; 
const END_HOUR = 24;  

export const PatientScheduling: React.FC<PatientSchedulingProps> = ({
  patients,
  currentDept,
  appointments,
  templates,
  procedures,
  staff,
  attendanceRecords,
  machineShifts,
  currentDate,
  onChangeDate,
  currentUser,
  onBookAppointment,
  onUpdateAppointment,
  onDeleteAppointment,
  onCopyToDateRange,
  onBatchLoadPreviousDay,
  onUndoBatchLoad,
  hasUndoData,
  onRecheckConflicts,
  onAddShift,
  onUpdateShift,
  onDeleteShift,
  onCleanupShifts,
  onVerifyAction,
  scheduleSnapshots = [],
  onSaveScheduleSnapshot,
  onUndoAppointmentChange,
  onUpdateAppointments,
  onUpdateTemplates,
  onUpdateStatus,
  onUpdatePatient,
  doctorExamBlocks = [],
  onOpenDoctorExamSync
}) => {
  const [activeTab, setActiveTab] = useState<'SCHEDULING' | 'TEMPLATES'>('SCHEDULING');
  const [pixelsPerMinute, setPixelsPerMinute] = useState(6.5);
  const deptKey = currentDept?.id || 'default';
  const canEditCurrentDept = currentUser.role === UserRole.ADMIN || (currentUser.editableDeptIds && currentUser.editableDeptIds.includes(currentDept.id));

  const [dischargingPatient, setDischargingPatient] = useState<Patient | null>(null);
  const [dischargeDateInput, setDischargeDateInput] = useState<string>('');

  const getSyncedDischargeExam = (patientId: string): DoctorExamBlock | null => {
    const matches = (doctorExamBlocks || []).filter(
      b => b && b.patientId === patientId && b.examKind === 'DISCHARGE'
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => `${b.sourceDate} ${b.sourceTime || b.startTime}`.localeCompare(`${a.sourceDate} ${a.sourceTime || a.startTime}`));
    return matches[0];
  };

  const getDischargeMismatchWithHis = (p: Patient | null | undefined): { syncedExam: DoctorExamBlock; tickedLabel: string; hisLabel: string } | null => {
    if (!p || p.status !== 'DISCHARGED') return null;
    const syncedExam = getSyncedDischargeExam(p.id);
    if (!syncedExam) return null;
    const disParts = extractLocalPartsFromDateTime(p.dischargeDate);
    if (!disParts || disParts.minutes < 0) return null;
    const hisMinutes = timeStringToMinutes(syncedExam.startTime);
    if (disParts.date === syncedExam.sourceDate && Math.abs(disParts.minutes - hisMinutes) <= 5) {
      return null;
    }
    return {
      syncedExam,
      tickedLabel: `${formatDate(disParts.date)} ${disParts.hhmm}`,
      hisLabel: `${formatDate(syncedExam.sourceDate)} ${syncedExam.startTime}`,
    };
  };

  const handleConfirmDischarge = async (openSyncAfter = false) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền thay đổi trạng thái bệnh nhân ở khoa này.");
      return;
    }
    if (!dischargingPatient || !onUpdateStatus) return;

    // Warn before silently deleting appointments that fall after a placeholder/early discharge time
    const pickedParts = extractLocalPartsFromDateTime(dischargeDateInput);
    if (pickedParts && pickedParts.minutes >= 0) {
      const affectedAppts = appointments.filter(a => {
        if (!a || a.isDeleted || a.patientId !== dischargingPatient.id) return false;
        if (a.date > pickedParts.date) return true;
        if (a.date === pickedParts.date) {
          const endMin = timeStringToMinutes(a.endTime || a.startTime || '00:00');
          return endMin > pickedParts.minutes;
        }
        return false;
      });
      if (affectedAppts.length > 0) {
        const proceed = window.confirm(
          `Lưu ý: Có ${affectedAppts.length} thủ thuật sau mốc ${formatDate(pickedParts.date)} ${pickedParts.hhmm} sẽ bị xóa khỏi lịch.\n\nNếu bạn chỉ muốn tích ra viện trước để đồng bộ giờ kết thúc (RV) từ HIS, hãy bấm "Hủy" và chọn giờ muộn hơn rồi đồng bộ lại giờ RV sau.\n\nBạn vẫn muốn tiếp tục?`
        );
        if (!proceed) return;
      }
    }

    const result = await onUpdateStatus(dischargingPatient, PatientStatus.DISCHARGED, dischargeDateInput);
    if (result !== false) {
      setDischargingPatient(null);
      if (openSyncAfter && onOpenDoctorExamSync) {
        onOpenDoctorExamSync('DISCHARGE');
      }
    }
  };

  const openDischargeModal = (p: Patient) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền ra viện bệnh nhân ở khoa này.");
      return;
    }
    const localParts = extractLocalPartsFromDateTime(p.dischargeDate);
    const nowTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
    const currentDischargeDate = localParts
      ? `${localParts.date}T${localParts.hhmm || nowTime}`
      : `${currentDate}T${nowTime}`;
    setDischargeDateInput(currentDischargeDate);
    setDischargingPatient(p);
  };

  const handleCancelDischarge = async (p: Patient) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền thay đổi trạng thái bệnh nhân ở khoa này.");
      return;
    }
    if (window.confirm(`Bạn có chắc chắn muốn hủy ra viện cho bệnh nhân ${p.name} không?`)) {
      if (onUpdateStatus) {
        await onUpdateStatus(p, PatientStatus.TREATING);
      }
    }
  };

  const [searchTerm, setSearchTerm] = useState(() => sessionStorage.getItem(`medflow_sched_search_${deptKey}`) || '');
  const [referringDeptFilter, setReferringDeptFilter] = useState<string>(() => sessionStorage.getItem(`medflow_sched_refDept_${deptKey}`) || 'ALL');
  const [procedureFilter, setProcedureFilter] = useState<string>(() => sessionStorage.getItem(`medflow_sched_proc_${deptKey}`) || 'ALL');
  const [showNoProcedureOnly, setShowNoProcedureOnly] = useState<boolean>(() => sessionStorage.getItem(`medflow_sched_noProc_${deptKey}`) === 'true');
  const [staffFilter, setStaffFilter] = useState<string>(() => sessionStorage.getItem(`medflow_sched_staff_${deptKey}`) || 'ALL');
  const [bedTypeFilters, setBedTypeFilters] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem(`medflow_sched_bedTypes_${deptKey}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isBedDropdownOpen, setIsBedDropdownOpen] = useState(false);
  const bedDropdownRef = useRef<HTMLDivElement>(null);

  const getBedLabel = () => {
    if (bedTypeFilters.length === 0) return 'Tất cả giường';
    if (bedTypeFilters.length === 4) return 'Tất cả giường';
    
    const labelMap: Record<string, string> = {
      'Nội trú': 'Nội trú',
      'Nội trú ban ngày': 'NT ban ngày',
      'Ngoại trú': 'Ngoại trú',
      'Khác': 'Khác'
    };
    
    return bedTypeFilters.map(b => labelMap[b] || b).join(', ');
  };

  const handleToggleBedType = (type: string) => {
    if (bedTypeFilters.includes(type)) {
      setBedTypeFilters(bedTypeFilters.filter(t => t !== type));
    } else {
      setBedTypeFilters([...bedTypeFilters, type]);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (bedDropdownRef.current && !bedDropdownRef.current.contains(event.target as Node)) {
        setIsBedDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const [showConflictedOnly, setShowConflictedOnly] = useState<boolean>(() => sessionStorage.getItem(`medflow_sched_conflict_${deptKey}`) === 'true');
  const [showUnassignedKtvOnly, setShowUnassignedKtvOnly] = useState<boolean>(false);
  const [showHasSpecialtyOnly, setShowHasSpecialtyOnly] = useState<boolean>(false);
  const [filterAdmissionDate, setFilterAdmissionDate] = useState<string>(() => sessionStorage.getItem(`medflow_sched_admDate_${deptKey}`) || '');
  const [showDischarged, setShowDischarged] = useState<string>(() => sessionStorage.getItem(`medflow_sched_discharged_${deptKey}`) || 'ALL');
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const [sortConfigs, setSortConfigs] = useState<SortConfig[]>([{ field: 'ADMISSION', direction: 'ASC' }]);
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(() => sessionStorage.getItem(`medflow_sched_selPat_${deptKey}`) || null);

  useEffect(() => {
    sessionStorage.setItem(`medflow_sched_search_${deptKey}`, searchTerm);
    sessionStorage.setItem(`medflow_sched_refDept_${deptKey}`, referringDeptFilter);
    sessionStorage.setItem(`medflow_sched_proc_${deptKey}`, procedureFilter);
    sessionStorage.setItem(`medflow_sched_noProc_${deptKey}`, String(showNoProcedureOnly));
    sessionStorage.setItem(`medflow_sched_staff_${deptKey}`, staffFilter);
    sessionStorage.setItem(`medflow_sched_bedTypes_${deptKey}`, JSON.stringify(bedTypeFilters));
    sessionStorage.setItem(`medflow_sched_conflict_${deptKey}`, String(showConflictedOnly));
    sessionStorage.setItem(`medflow_sched_admDate_${deptKey}`, filterAdmissionDate);
    sessionStorage.setItem(`medflow_sched_discharged_${deptKey}`, showDischarged);
    if (selectedPatientId) {
      sessionStorage.setItem(`medflow_sched_selPat_${deptKey}`, selectedPatientId);
    }
  }, [
    deptKey, searchTerm, referringDeptFilter, procedureFilter, showNoProcedureOnly,
    staffFilter, bedTypeFilters, showConflictedOnly, filterAdmissionDate, showDischarged, selectedPatientId
  ]);
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [isBatchLoadModalOpen, setIsBatchLoadModalOpen] = useState(false);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [isQuickScheduleModalOpen, setIsQuickScheduleModalOpen] = useState(false);
  
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isStaffTimelineModalOpen, setIsStaffTimelineModalOpen] = useState(false);
  const [isSavingVersion, setIsSavingVersion] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const isApplyingRef = useRef(false);

  const handleSaveSnapshot = async () => {
    if (!currentDept || !onSaveScheduleSnapshot) return;
    setIsSavingVersion(true);
    try {
      await onSaveScheduleSnapshot(currentDept.id, currentDate);
      const deptAppts = appointments.filter(a => a.deptId === currentDept.id && a.date === currentDate);
      setSessionBaseline(currentDept.id, currentDate, deptAppts);
      setFilterModifiedOnly(false);
    } finally {
      setIsSavingVersion(false);
    }
  };

  const [filterModifiedOnly, setFilterModifiedOnly] = useState<boolean>(false);

  const isAnyFilterActive = useMemo(() => {
    return !!(
      searchTerm !== '' ||
      referringDeptFilter !== 'ALL' ||
      procedureFilter !== 'ALL' ||
      showNoProcedureOnly !== false ||
      staffFilter !== 'ALL' ||
      bedTypeFilters.length > 0 ||
      showConflictedOnly !== false ||
      filterAdmissionDate !== '' ||
      showDischarged !== 'ALL' ||
      filterModifiedOnly !== false
    );
  }, [
    searchTerm,
    referringDeptFilter,
    procedureFilter,
    showNoProcedureOnly,
    staffFilter,
    bedTypeFilters,
    showConflictedOnly,
    filterAdmissionDate,
    showDischarged,
    filterModifiedOnly
  ]);

  const handleClearAllFilters = () => {
    setSearchTerm('');
    setReferringDeptFilter('ALL');
    setProcedureFilter('ALL');
    setShowNoProcedureOnly(false);
    setStaffFilter('ALL');
    setBedTypeFilters([]);
    setShowConflictedOnly(false);
    setFilterAdmissionDate('');
    setShowDischarged('ALL');
    setFilterModifiedOnly(false);
  };

  const baselineInfo = useMemo(() => {
    return getBaselineAppointments(currentDept.id, currentDate, appointments, scheduleSnapshots);
  }, [currentDept.id, currentDate, appointments, scheduleSnapshots]);

  const deviations: DeviationItem[] = useMemo(() => {
    const deptAppts = appointments.filter(a => a.deptId === currentDept.id && a.date === currentDate);
    return calculateDeviations(deptAppts, baselineInfo.baselineAppts, patients, procedures, staff, currentDept.id, currentDate, baselineInfo.isExplicitSnapshot);
  }, [appointments, baselineInfo, currentDept.id, currentDate, patients, procedures, staff]);

  const [isSaveTemplateModalOpen, setIsSaveTemplateModalOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateGroup, setTemplateGroup] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  
  const [isLoadTemplateModalOpen, setIsLoadTemplateModalOpen] = useState(false);
  const [targetPatientIdForApply, setTargetPatientIdForApply] = useState<string>('');
  const [templateSearchQuery, setTemplateSearchQuery] = useState('');
  const [isTemplateSortDesc, setIsTemplateSortDesc] = useState(false);
  const [collapsedTemplateGroups, setCollapsedTemplateGroups] = useState<Record<string, boolean>>({});
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<AppointmentTemplate | null>(null);
  const [includeStaffInTemplate, setIncludeStaffInTemplate] = useState(true);
  const [loadMode, setLoadMode] = useState<'REPLACE' | 'APPEND'>('APPEND');
  const [isTplProcModalOpen, setIsTplProcModalOpen] = useState(false);
  const [editingTplProcIndex, setEditingTplProcIndex] = useState<number | null>(null);

  const handleSaveTplProc = (proc: TemplateProcedure) => {
    if (!editingTemplate) return;
    const newProcs = [...(editingTemplate.procedures || [])];
    if (editingTplProcIndex !== null) {
      newProcs[editingTplProcIndex] = proc;
    } else {
      newProcs.push(proc);
    }
    setEditingTemplate({ ...editingTemplate, procedures: newProcs });
    setIsTplProcModalOpen(false);
  };

  useEffect(() => {
    if (isLoadTemplateModalOpen) {
      if (selectedPatientId) {
        setTargetPatientIdForApply(selectedPatientId);
      }
    }
  }, [isLoadTemplateModalOpen, selectedPatientId]);

  const hasMachineProcedures = useMemo(() => {
    return procedures.some(p => p.deptId === currentDept.id && p.requireMachine && (p.machineCapacity || 1) > 1 && p.availableMachines && p.availableMachines.length > 0);
  }, [procedures, currentDept.id]);

  // Derived helper lists for actual existing day data filters (no virtual filter data)
  const activeApptsToday = useMemo(() => {
    return appointments.filter(a => a.date === currentDate);
  }, [appointments, currentDate]);

  const activeProcedures = useMemo(() => {
    const todayProcIds = new Set(activeApptsToday.map(a => a.procedureId));
    return procedures.filter(p => todayProcIds.has(p.id));
  }, [activeApptsToday, procedures]);

  const activeStaff = useMemo(() => {
    const todayStaffIds = new Set();
    activeApptsToday.forEach(a => {
      if (a.staffId) todayStaffIds.add(a.staffId);
      if (a.assistant1Id) todayStaffIds.add(a.assistant1Id);
      if (a.assistant2Id) todayStaffIds.add(a.assistant2Id);
    });
    return staff.filter(s => todayStaffIds.has(s.id));
  }, [activeApptsToday, staff]);

  const allDeptMachines = useMemo(() => {
    const machines = new Set<string>();
    procedures.filter(p => p.deptId === currentDept.id).forEach(p => {
      p.availableMachines?.forEach(m => machines.add(m));
    });
    return Array.from(machines).sort();
  }, [procedures, currentDept.id]);

  const existingFolders = useMemo(() => {
    const groups = new Set<string>();
    templates.filter(t => t.deptId === currentDept.id).forEach(t => {
      if (t.group) groups.add(t.group);
      if (t.isFolder) groups.add(t.name);
    });
    
    const allPaths = new Set<string>();
    groups.forEach(g => {
        const parts = g.split('/').filter(Boolean);
        let current = '';
        parts.forEach(p => {
            current = current ? `${current}/${p.trim()}` : p.trim();
            allPaths.add(current);
        });
    });
    
    return Array.from(allPaths).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [templates, currentDept.id]);


  useEffect(() => {
    if (selectedTemplateId) {
      const tpl = templates.find(t => t.id === selectedTemplateId);
      if (tpl) {
        setEditingTemplate(JSON.parse(JSON.stringify(tpl)));
      }
    } else {
      setEditingTemplate(null);
    }
  }, [selectedTemplateId]);

  useEffect(() => {
    if (!isLoadTemplateModalOpen) {
      setTemplateSearchQuery('');
    }
  }, [isLoadTemplateModalOpen]);

  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    originalStartMin: number;
    currentStartMin: number;
    duration: number;
  } | null>(null);

  const timelineContainerRef = useRef<HTMLDivElement>(null);

  const isSupportDept = currentDept.type === DepartmentType.SUPPORT;
  const clinicalDepartments = DEPARTMENTS.filter(d => d.type === DepartmentType.CLINICAL);
  
  const visiblePatients = useMemo(() => {
    const list = patients.filter(p => {
      // Bệnh nhân chưa vào viện vào thời điểm currentDate
      const admissionDateStr = getLocalDateString(p.admissionDate);
      if (currentDate < admissionDateStr) return false;

      // Logic lọc theo trạng thái điều trị gắn chặt với currentDate
      const isDischarged = p.status === 'DISCHARGED';
      const dischargeDateStr = getLocalDateString(p.dischargeDate);

      // Loại bỏ hoàn toàn bệnh nhân đã ra viện từ trước ngày làm việc (currentDate)
      if (isDischarged && dischargeDateStr && dischargeDateStr < currentDate) {
        return false;
      }

      if (currentDept.type === DepartmentType.CLINICAL) {
        if (p.admittedByDeptId !== currentDept.id) return false;

        const isDischargedOnActiveDate = isDischarged && dischargeDateStr === currentDate;
        const isTreatingOnActiveDate = !isDischarged || (dischargeDateStr && dischargeDateStr > currentDate);

        if (showDischarged === 'DISCHARGED') {
          // Tab "Ra viện": Chỉ giữ BN ra viện trong ngày hiện tại (currentDate)
          if (!isDischargedOnActiveDate) return false;
        } else if (showDischarged === 'TREATING') {
          // Tab "Đang điều trị": Chỉ giữ BN đang điều trị trong ngày hiện tại (currentDate)
          if (!isTreatingOnActiveDate) return false;
        } else {
          // Tab "Tất cả": Chỉ giữ BN hiện diện trong ngày hiện tại (đang điều trị hoặc ra viện trong ngày)
          if (!isTreatingOnActiveDate && !isDischargedOnActiveDate) return false;
        }
        return true;
      } else {
        // Logic chuyên khoa: Hiển thị nếu đã được referral HOẶC được admit trực tiếp
        if (p.admittedByDeptId === currentDept.id) {
          const isDischargedOnActiveDate = isDischarged && dischargeDateStr === currentDate;
          const isTreatingOnActiveDate = !isDischarged || (dischargeDateStr && dischargeDateStr > currentDate);

          if (showDischarged === 'DISCHARGED') {
            if (!isDischargedOnActiveDate) return false;
          } else if (showDischarged === 'TREATING') {
            if (!isTreatingOnActiveDate) return false;
          } else {
            if (!isTreatingOnActiveDate && !isDischargedOnActiveDate) return false;
          }
          return true;
        }
        
        return p.referrals?.some(r => {
            const s = (r.specialty || '').toLowerCase().trim();
            const dId = currentDept.id.toLowerCase().trim();
            const dName = currentDept.name.toLowerCase().trim();
            
            // Unify matching logic
            const isMatch = s === dId || s === dName || dName.includes(s) || s.includes(dName) ||
                           (s.includes('phcn') && dId.includes('phcn')) ||
                           (s.includes('cdha') && dId.includes('cdha')) ||
                           (s.includes('xetnghiem') && dId.includes('xetnghiem')) ||
                           (s.includes('duoc') && dId.includes('duoc')) ||
                           (dId === 'dept_phcn' && s === 'dept_phcn') ||
                           (dId === 'dept_cdha' && s === 'dept_cdha') ||
                           (dId === 'dept_xetnghiem' && s === 'dept_xetnghiem');
                           
            if (!isMatch) return false;

            const refDate = r.referralDate || getLocalDateString(p.admissionDate);
            // patients referred on the same day OR in the past should be visible
            if (currentDate < refDate) return false;

            // Logic lọc theo trạng thái kết thúc tại chuyên khoa (Tab Đang điều trị / Ra viện)
            const isFinished = r.status === 'FINISHED';
            const finishedDateStr = r.finishedDate || '';

            // Loại bỏ hoàn toàn nếu đã hoàn thành chỉ định chuyên khoa từ các ngày trước
            if (isFinished && finishedDateStr && finishedDateStr < currentDate) {
              return false;
            }

            const isFinishedOnActiveDate = isFinished && finishedDateStr === currentDate;
            const isTreatingOnActiveDateRef = !isFinished || (finishedDateStr && finishedDateStr > currentDate);

            if (showDischarged === 'DISCHARGED') {
              // Tab "Ra viện": Chỉ giữ BN hoàn thành trong ngày làm việc hiện tại
              if (!isFinishedOnActiveDate) return false;
            } else if (showDischarged === 'TREATING') {
              // Tab "Đang điều trị": Chỉ giữ BN đang điều trị tại khoa trong ngày làm việc
              if (!isTreatingOnActiveDateRef) return false;
            } else {
              // Tab "Tất cả": Chỉ giữ BN hiện diện trong ngày làm việc
              if (!isTreatingOnActiveDateRef && !isFinishedOnActiveDate) return false;
            }

            return true;
        }) ?? false;
      }
    });

    return list;
  }, [patients, currentDept, currentDate, showDischarged]);

  const patientApptsMap = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    activeApptsToday.forEach(a => {
      const list = map.get(a.patientId);
      if (list) {
        list.push(a);
      } else {
        map.set(a.patientId, [a]);
      }
    });
    return map;
  }, [activeApptsToday]);

  const allDynamicConflicts = useMemo(() => {
    const conflicts = new Map<string, ConflictDetail[]>();
    activeApptsToday.forEach(a => {
      const res = checkConflict(
        a.startTime,
        a.endTime,
        a.date,
        a.staffId,
        a.patientId,
        activeApptsToday,
        staff,
        procedures,
        attendanceRecords,
        patients,
        a.procedureId,
        a.id,
        a.assistant1Id,
        a.assistant2Id,
        a,
        doctorExamBlocks
      );
      if (res.conflictDetails.length > 0) {
        conflicts.set(a.id, res.conflictDetails);
      }
    });
    return conflicts;
  }, [activeApptsToday, staff, procedures, attendanceRecords, patients, doctorExamBlocks]);

  const procedureDeptById = useMemo(() => {
    const map = new Map<string, string>();
    procedures.forEach(p => {
      if (p.deptId) map.set(p.id, p.deptId);
    });
    return map;
  }, [procedures]);

  const patientIdsWithCurrentDeptAppts = useMemo(() => {
    const ids = new Set<string>();
    activeApptsToday.forEach(a => {
      if (a.isDeleted) return;
      const procDeptId = procedureDeptById.get(a.procedureId) || a.deptId;
      if (procDeptId === currentDept.id) {
        ids.add(a.patientId);
      }
    });
    return ids;
  }, [activeApptsToday, procedureDeptById, currentDept.id]);

  const patientIdsWithIssues = useMemo(() => {
    const issuePatients = new Set<string>();
    activeApptsToday.forEach(a => {
      if (a.isDeleted) return;
      const procDeptId = procedureDeptById.get(a.procedureId) || a.deptId;
      if (procDeptId !== currentDept.id) return;
      const details = allDynamicConflicts.get(a.id);
      const hasConflict = Boolean(details && details.some(c => c.level === 1));
      const hasWarning = Boolean(details && details.some(c => c.level === 2));

      if (hasConflict || hasWarning) {
        issuePatients.add(a.patientId);
      }
    });
    // Also flag patients whose doctor exam falls on a doctor's off day/shift (except :01/:02) or overlaps a real procedure (NEVER exam-vs-exam)
    (doctorExamBlocks || []).forEach(b => {
      if (!b || b.date !== currentDate || b.deptId !== currentDept.id) return;
      if (getDoctorExamAttendanceConflict(b, attendanceRecords, staff)) {
        issuePatients.add(b.patientId);
        return;
      }
      const procConflicts = getDoctorExamProcedureConflicts(b, activeApptsToday, procedures, patients);
      if (procConflicts.length > 0) {
        issuePatients.add(b.patientId);
      }
    });
    return issuePatients;
  }, [activeApptsToday, allDynamicConflicts, procedureDeptById, currentDept.id, doctorExamBlocks, currentDate, attendanceRecords, staff, procedures, patients]);

  const patientIdsUnassignedKtv = useMemo(() => {
    const waiting = new Set<string>();
    activeApptsToday.forEach(a => {
      if (!a.isDeleted && a.status === 'PENDING' && !a.staffId) {
        waiting.add(a.patientId);
      }
    });
    return waiting;
  }, [activeApptsToday]);

  const patientIdsWithSpecialty = useMemo(() => {
    const ids = new Set<string>();
    if (isSupportDept) return ids;
    activeApptsToday.forEach(a => {
      if (a.isDeleted) return;
      const pr = procedures.find(p => p.id === a.procedureId);
      const pDeptId = pr?.deptId || a.deptId;
      const pDept = DEPARTMENTS.find(d => d.id === pDeptId);
      if (pDeptId !== currentDept.id && pDept?.type === DepartmentType.SUPPORT) {
        ids.add(a.patientId);
      }
    });
    return ids;
  }, [activeApptsToday, procedures, currentDept.id, isSupportDept]);

  const filteredPatients = visiblePatients.filter(p => {
    const term = searchTerm.trim().toLowerCase();
    const matchesSearch = !term || 
                         (p.name || '').toLowerCase().includes(term) || 
                         (p.code || '').toLowerCase().includes(term) ||
                         (p.bedNumber || '').toLowerCase().includes(term) ||
                         (p.roomNumber && p.roomNumber.toLowerCase().includes(term));
    
    const matchesDept = referringDeptFilter === 'ALL' || p.admittedByDeptId === referringDeptFilter;
    const matchesAdmissionDate = !filterAdmissionDate || p.admissionDate.startsWith(filterAdmissionDate);
    
    const patientAppts = patientApptsMap.get(p.id) || [];
    const matchesProcedure = procedureFilter === 'ALL' || patientAppts.some(a => a.procedureId === procedureFilter);
    const matchesNoProcedure = !showNoProcedureOnly || !patientIdsWithCurrentDeptAppts.has(p.id);
    const matchesStaff = staffFilter === 'ALL' || patientAppts.some(a => a.staffId === staffFilter || a.assistant1Id === staffFilter || a.assistant2Id === staffFilter);
    const matchesBedType = bedTypeFilters.length === 0 || bedTypeFilters.includes(p.bedType || 'Nội trú');
    
    const hasConflictAppt = patientIdsWithIssues.has(p.id);
    const matchesConflict = !showConflictedOnly || hasConflictAppt;
    const isTimeOnlySupportView = currentDept.id === 'dept_xetnghiem' || currentDept.id === 'dept_phcn' || currentDept.id === 'dept_cdha';
    const matchesUnassignedKtv = isTimeOnlySupportView || !showUnassignedKtvOnly || patientIdsUnassignedKtv.has(p.id);
    const matchesHasSpecialty = isSupportDept || !showHasSpecialtyOnly || patientIdsWithSpecialty.has(p.id);
    
    // Fix: Discharged patients should be visible if showDischarged is true, even if they are "scheduled"
    const isDischarged = p.status === 'DISCHARGED';
    
    const matchesModified = !filterModifiedOnly || deviations.some(d => d.patientId === p.id && d.date === currentDate);
    
    return matchesSearch && matchesDept && matchesAdmissionDate && matchesProcedure && matchesNoProcedure && matchesStaff && matchesBedType && matchesConflict && matchesUnassignedKtv && matchesHasSpecialty && matchesModified;
  }).sort((a, b) => {
    // Prioritize patients admitted by current department
    const aIsCurrent = a.admittedByDeptId === currentDept.id;
    const bIsCurrent = b.admittedByDeptId === currentDept.id;
    if (aIsCurrent && !bIsCurrent) return -1;
    if (!aIsCurrent && bIsCurrent) return 1;

    for (const config of sortConfigs) {
      let cmp = 0;
      if (config.field === 'NAME') {
        const getFirstName = (fullName?: string) => {
          if (!fullName) return '';
          const parts = fullName.trim().split(/\s+/);
          return parts.length > 0 ? parts[parts.length - 1] : fullName;
        };
        const firstNameA = getFirstName(a.name);
        const firstNameB = getFirstName(b.name);
        cmp = firstNameA.localeCompare(firstNameB, 'vi');
        if (cmp === 0) {
          cmp = (a.name || '').localeCompare(b.name || '', 'vi');
        }
      } else if (config.field === 'ROOM_BED') {
        const roomA = a.roomNumber || '';
        const roomB = b.roomNumber || '';
        cmp = roomA.localeCompare(roomB, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp === 0) {
          cmp = (a.bedNumber || '').localeCompare(b.bedNumber || '', undefined, { numeric: true, sensitivity: 'base' });
        }
      } else if (config.field === 'ADMISSION') {
        cmp = new Date(a.admissionDate).getTime() - new Date(b.admissionDate).getTime();
      }
      if (cmp !== 0) {
        return config.direction === 'ASC' ? cmp : -cmp;
      }
    }
    return 0;
  });

  const noProcedureCount = useMemo(() => {
    return visiblePatients.filter(p => !patientIdsWithCurrentDeptAppts.has(p.id)).length;
  }, [visiblePatients, patientIdsWithCurrentDeptAppts]);

  const issueCount = useMemo(() => {
    return visiblePatients.filter(p => patientIdsWithIssues.has(p.id)).length;
  }, [visiblePatients, patientIdsWithIssues]);

  const unassignedKtvCount = useMemo(() => {
    return visiblePatients.filter(p => patientIdsUnassignedKtv.has(p.id)).length;
  }, [visiblePatients, patientIdsUnassignedKtv]);

  const hasSpecialtyCount = useMemo(() => {
    return visiblePatients.filter(p => patientIdsWithSpecialty.has(p.id)).length;
  }, [visiblePatients, patientIdsWithSpecialty]);

  const getPatientAppointmentsForDate = (patientId: string) => {
    const raw = patientApptsMap.get(patientId) || [];
    const seen = new Set<string>();
    const unique = raw.filter(a => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });

    return unique.sort((a, b) => {
      const aIsCurrent = a.deptId === currentDept.id;
      const bIsCurrent = b.deptId === currentDept.id;
      
      if (aIsCurrent && !bIsCurrent) return -1;
      if (!aIsCurrent && bIsCurrent) return 1;
      
      return (a.startTime || '').localeCompare(b.startTime || '');
    });
  };

  const selectedPatient = patients.find(p => p.id === selectedPatientId);
  const patientAppointments = selectedPatient ? getPatientAppointmentsForDate(selectedPatient.id) : [];

  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  const handleOpenNoteModal = () => {
    if (!selectedPatient) return;
    setNoteInput(selectedPatient.note || '');
    setIsNoteModalOpen(true);
  };

  const handleSaveNote = async () => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền chỉnh sửa ghi chú bệnh nhân ở khoa này.");
      return;
    }
    if (!selectedPatient) return;
    try {
      setIsSavingNote(true);
      const cleanNote = noteInput.trim() ? noteInput.trim() : null;
      const updatedPatient: Patient = {
        ...selectedPatient,
        note: cleanNote,
        updatedAt: new Date().toISOString()
      };

      if (onUpdatePatient) {
        await onUpdatePatient(updatedPatient);
      } else if (db) {
        const clean = JSON.parse(JSON.stringify(updatedPatient, (k, v) => v === undefined ? null : v));
        await setDoc(doc(db, "patients", updatedPatient.id), clean);
      }
      setIsNoteModalOpen(false);
    } catch (err) {
      console.error("Failed to save patient note:", err);
      alert("Không thể lưu ghi chú lên dữ liệu tổng. Vui lòng thử lại.");
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleDeleteNote = async () => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền xóa ghi chú bệnh nhân ở khoa này.");
      return;
    }
    if (!selectedPatient || !selectedPatient.note) return;
    if (!window.confirm("Bạn có chắc chắn muốn xóa ghi chú của bệnh nhân này?")) return;
    try {
      setIsSavingNote(true);
      const updatedPatient: Patient = {
        ...selectedPatient,
        note: null,
        updatedAt: new Date().toISOString()
      };

      if (onUpdatePatient) {
        await onUpdatePatient(updatedPatient);
      } else if (db) {
        const clean = JSON.parse(JSON.stringify(updatedPatient, (k, v) => v === undefined ? null : v));
        await setDoc(doc(db, "patients", updatedPatient.id), clean);
      }
      setIsNoteModalOpen(false);
    } catch (err) {
      console.error("Failed to delete patient note:", err);
      alert("Không thể xóa ghi chú trên dữ liệu tổng. Vui lòng thử lại.");
    } finally {
      setIsSavingNote(false);
    }
  };

  const patientTimeRange = useMemo(() => {
    return { start: START_HOUR, end: END_HOUR };
  }, []);

  const patientAppointmentsWithRow = useMemo(() => {
    const sorted = [...patientAppointments].sort((a, b) => {
      return timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime);
    });
    return sorted.map((appt, rowIndex) => {
      return { ...appt, rowIndex };
    });
  }, [patientAppointments]);

  const patientExamsToday = useMemo(() => {
    if (!selectedPatient) return [];
    return (doctorExamBlocks || [])
      .filter(b => b && b.patientId === selectedPatient.id && b.date === currentDate)
      .sort((a, b) => (a.sourceTime || a.startTime).localeCompare(b.sourceTime || b.startTime));
  }, [doctorExamBlocks, selectedPatient, currentDate]);

  // Unified chronological rows for the patient timeline canvas: real appointments + read-only HIS doctor exam cards
  const patientTimelineItems = useMemo(() => {
    type RawTimelineItem =
      | { kind: 'APPT'; id: string; startMin: number; appt: Appointment }
      | { kind: 'EXAM'; id: string; startMin: number; exam: DoctorExamBlock };
    type TimelineItem = RawTimelineItem & { rowIndex: number };
    const items: RawTimelineItem[] = [];
    patientAppointments.forEach(appt => {
      items.push({
        kind: 'APPT',
        id: appt.id,
        startMin: timeStringToMinutes(appt.startTime),
        appt,
      });
    });
    patientExamsToday.forEach(exam => {
      items.push({
        kind: 'EXAM',
        id: `his_exam_${exam.id}`,
        startMin: timeStringToMinutes(exam.startTime),
        exam,
      });
    });
    items.sort((a, b) => {
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      // Show exam cards slightly before regular procedures at the exact same minute
      if (a.kind !== b.kind) return a.kind === 'EXAM' ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    return items.map((item, rowIndex): TimelineItem => ({ ...item, rowIndex }));
  }, [patientAppointments, patientExamsToday]);

  // Track earliest appointment start time to trigger automatic scrolling on changes
  const earliestApptStartTime = useMemo(() => {
    if (patientAppointments.length === 0) return '';
    const earliest = patientAppointments.reduce((earliest, current) => {
      return timeStringToMinutes(current.startTime) < timeStringToMinutes(earliest.startTime) ? current : earliest;
    });
    return earliest.startTime;
  }, [patientAppointments]);

  const TIMELINE_LABEL_COL_WIDTH = 132;

  useEffect(() => {
    if (selectedPatientId && timelineContainerRef.current) {
      if (patientAppointments.length > 0) {
        // Find the earliest appointment
        const earliestAppt = patientAppointments.reduce((earliest, current) => {
          return timeStringToMinutes(current.startTime) < timeStringToMinutes(earliest.startTime) ? current : earliest;
        });
        
        const startMin = timeStringToMinutes(earliestAppt.startTime);
        const leftPosition = (startMin - patientTimeRange.start * 60) * pixelsPerMinute;
        
        // Scroll directly to the earliest appointment (reset top to 0 when switching dept/patient)
        timelineContainerRef.current.scrollTo({
          left: Math.max(0, leftPosition - 24),
          top: 0,
          behavior: 'smooth'
        });
      } else {
        // If no appointments, scroll to 8:00 AM (8 * 60 = 480 mins)
        const leftPosition = (8 * 60 - patientTimeRange.start * 60) * pixelsPerMinute;
        timelineContainerRef.current.scrollTo({
          left: Math.max(0, leftPosition - 24),
          top: 0,
          behavior: 'smooth'
        });
      }
    }
  }, [selectedPatientId, currentDept.id, currentDate, earliestApptStartTime, patientTimeRange.start, pixelsPerMinute]);

  const templateDifferences = useMemo(() => {
    const differences: { templateId: string; templateName: string, appointments: Appointment[], mismatch: boolean }[] = [];
    const usedTemplateIds = new Set<string>();
    
    // Find all templates associated with this patient's appointments today in currentDept
    for (const appt of patientAppointments) {
      if (appt.templateId && appt.deptId === currentDept.id) {
        usedTemplateIds.add(appt.templateId);
      }
    }

    // Full set of appointments for this patient today in current department
    const currentDeptAppts = patientAppointments.filter(a => a.deptId === currentDept.id);
    const sortedDeptAppts = [...currentDeptAppts].sort((a, b) => timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime));

    usedTemplateIds.forEach((tid) => {
      const tmpl = templates.find(t => t.id === tid);
      if (!tmpl) return;
      
      const sortedTmplProcs = [...(tmpl.procedures || [])].sort((a, b) => timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime));
      
      let isMismatch = false;
      if (sortedDeptAppts.length !== sortedTmplProcs.length) {
        isMismatch = true;
      } else {
        for (let i = 0; i < sortedDeptAppts.length; i++) {
          const a = sortedDeptAppts[i];
          const t = sortedTmplProcs[i];
          if (a.procedureId !== t.procedureId || a.startTime !== t.startTime || a.endTime !== t.endTime) {
            isMismatch = true;
            break;
          }
          if (t.staffId && t.staffId !== a.staffId) { isMismatch = true; break; }
          if (t.assistant1Id && t.assistant1Id !== a.assistant1Id) { isMismatch = true; break; }
          if (t.assistant2Id && t.assistant2Id !== a.assistant2Id) { isMismatch = true; break; }
          if (t.assignedMachineId && t.assignedMachineId !== a.assignedMachineId) { isMismatch = true; break; }
        }
      }
      
      if (isMismatch) {
        differences.push({ templateId: tid, templateName: tmpl.name, appointments: sortedDeptAppts, mismatch: true });
      }
    });
    return differences;
  }, [patientAppointments, templates, currentDept.id]);

  // Kiểm tra xem bệnh nhân đã kết thúc khám tại chuyên khoa này chưa
  const isReferralFinished = useMemo(() => {
    if (!selectedPatient || !isSupportDept) return false;
    const ref = selectedPatient.referrals?.find(r => {
      const s = (r.specialty || '').toLowerCase();
      const dId = currentDept.id.toLowerCase();
      const dName = currentDept.name.toLowerCase();
      return s === dId || s === dName || dName.includes(s) || s.includes(dName) ||
             (s.includes('phcn') && dId.includes('phcn')) ||
             (s.includes('cdha') && dId.includes('cdha')) ||
             (s.includes('xetnghiem') && dId.includes('xetnghiem')) ||
             (s.includes('duoc') && dId.includes('duoc')) ||
             (dId === 'dept_phcn' && s === 'dept_phcn') ||
             (dId === 'dept_cdha' && s === 'dept_cdha') ||
             (dId === 'dept_xetnghiem' && s === 'dept_xetnghiem');
    });
    return ref?.status === 'FINISHED' && ref.finishedDate && currentDate >= ref.finishedDate;
  }, [selectedPatient, currentDept, currentDate, isSupportDept]);

  const handleSaveTemplate = async () => {
    if (!selectedPatientId || !templateName.trim() || !db) return;
    
    const finalGroup = templateGroup === 'NEW' ? newGroupName.trim() : templateGroup;
    
    const patientAppointments = appointments.filter(
      a => a.patientId === selectedPatientId && a.date === currentDate && a.deptId === currentDept.id
    );
    
    if (patientAppointments.length === 0) {
      alert('Bệnh nhân chưa có lịch trình nào trong ngày này để lưu mẫu.');
      return;
    }

    const templateProcedures: TemplateProcedure[] = patientAppointments.map(a => {
      const proc: any = {
        procedureId: a.procedureId,
        staffId: a.staffId || null,
        startTime: a.startTime,
        endTime: a.endTime,
      };
      if (a.assistant1Id !== undefined) proc.assistant1Id = a.assistant1Id;
      if (a.assistant2Id !== undefined) proc.assistant2Id = a.assistant2Id;
      if (a.notes !== undefined) proc.notes = a.notes;
      if (a.assignedMachineId !== undefined) proc.assignedMachineId = a.assignedMachineId;
      if (a.selectedDurationOptionId !== undefined) proc.selectedDurationOptionId = a.selectedDurationOptionId;
      if (a.mainBusyStart !== undefined) proc.mainBusyStart = a.mainBusyStart;
      if (a.mainBusyEnd !== undefined) proc.mainBusyEnd = a.mainBusyEnd;
      if (a.asst1BusyStart !== undefined) proc.asst1BusyStart = a.asst1BusyStart;
      if (a.asst1BusyEnd !== undefined) proc.asst1BusyEnd = a.asst1BusyEnd;
      if (a.asst2BusyStart !== undefined) proc.asst2BusyStart = a.asst2BusyStart;
      if (a.asst2BusyEnd !== undefined) proc.asst2BusyEnd = a.asst2BusyEnd;
      if (a.restMinutes !== undefined) proc.restMinutes = a.restMinutes;
      if (a.allowSameAssistant !== undefined) proc.allowSameAssistant = a.allowSameAssistant;
      else if (a.assistant1Id && a.assistant1Id === a.assistant2Id) proc.allowSameAssistant = true;
      return proc as TemplateProcedure;
    });

    const newTemplate: AppointmentTemplate = {
      id: `tpl_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      name: templateName.trim(),
      group: finalGroup || undefined,
      deptId: currentDept.id,
      procedures: templateProcedures
    };

    // Deep clean undefined values
    const cleanTemplate = JSON.parse(JSON.stringify(newTemplate));

    try {
      await setDoc(doc(db, "templates", cleanTemplate.id), cleanTemplate);
      onUpdateTemplates?.(prev => {
        const exists = prev.some(t => t.id === cleanTemplate.id);
        if (exists) return prev.map(t => t.id === cleanTemplate.id ? cleanTemplate : t);
        return [...prev, cleanTemplate];
      });
      setIsSaveTemplateModalOpen(false);
      setTemplateName('');
      setTemplateGroup('');
      setNewGroupName('');
      alert('Lưu mẫu thành công!');
    } catch (error) {
      console.error("Error saving template:", error);
      alert(`Có lỗi xảy ra khi lưu mẫu: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (!db) return;
    
    // Check if any patient is using this template today
    const inUseByAppts = appointments.filter(a => a.date === currentDate && a.templateId === templateId);
    if (inUseByAppts.length > 0) {
      const patientNames = Array.from(new Set(inUseByAppts.map(a => patients.find(p => p.id === a.patientId)?.name))).filter(Boolean);
      alert(`Không thể xóa mẫu này vì đang có ${patientNames.length} bệnh nhân sử dụng hôm nay: ${patientNames.join(', ')}. Vui lòng gỡ mẫu khỏi lịch bệnh nhân trước khi xóa.`);
      return;
    }

    try {
      await deleteDoc(doc(db, "templates", templateId));
      if (selectedTemplateId === templateId) {
        setSelectedTemplateId(null);
      }
      onUpdateTemplates?.(prev => prev.filter(t => t.id !== templateId));
    } catch (error) {
      console.error("Error deleting template:", error);
      alert("Không thể xóa mẫu trên dữ liệu tổng. Vui lòng thử lại.");
    }
  };

  const handleSelectTemplate = (template: AppointmentTemplate) => {
    setSelectedTemplateId(template.id);
    setEditingTemplate(JSON.parse(JSON.stringify(template)));
  };

  /** Recursive component for nested template groups */
  const renderTemplateItems = (path: string, items: any[], level: number = 0) => {
    const groupName = path.split('/').pop()?.trim() || 'Khác';
    const isCollapsed = templateSearchQuery ? false : (collapsedTemplateGroups[path] || false);
    const indent = level * 10;

    return (
      <div key={path} className="space-y-1">
        <div 
          onClick={() => setCollapsedTemplateGroups(prev => ({ ...prev, [path]: !prev[path] }))}
          className="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-slate-100/50 rounded-lg group/header transition-colors"
          style={{ paddingLeft: `${indent + 8}px` }}
        >
          <ChevronDown size={14} className={`text-slate-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
          <FolderOpen size={16} className={`${isCollapsed ? 'text-slate-300' : 'text-blue-400'} transition-colors`} />
          <h4 className={`text-[11px] font-black uppercase tracking-wider ${isCollapsed ? 'text-slate-400' : 'text-slate-600'}`}>{groupName}</h4>
          <span className="text-[10px] text-slate-400 font-medium ml-auto bg-slate-100 px-1.5 py-0.5 rounded-full">
            {items.filter(i => !i.isGroup).length + items.filter(i => i.isGroup).length}
          </span>
        </div>

        {!isCollapsed && (
          <div className="space-y-1">
            {items.map((item) => {
              if (item.isGroup) {
                return renderTemplateItems(item.path, item.items, level + 1);
              }
              
              const template = item.template;
              if (!template) return null;
              const templateProcIds = (template.procedures || []).map((p: TemplateProcedure) => `${p.procedureId}_${p.startTime}_${p.endTime}`).sort();
              const templateKey = templateProcIds.join('|');
              
              const patientIdsWithThisTpl = new Set<string>();
              appointments.forEach(a => {
                if (a.date === currentDate && a.deptId === currentDept.id && a.templateId === template.id) {
                  patientIdsWithThisTpl.add(a.patientId);
                }
              });

              const usedPatients: {id: string, name: string, age: string | number, bed: string, isModified: boolean, appts: Appointment[]}[] = [];
              patientIdsWithThisTpl.forEach((pId) => {
                const p = patients.find(pat => pat.id === pId);
                if (p) {
                  const patDeptAppts = appointments
                    .filter(a => a.patientId === pId && a.date === currentDate && a.deptId === currentDept.id)
                    .sort((a, b) => timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime));
                  const patientProcIds = patDeptAppts.map(a => `${a.procedureId}_${a.startTime}_${a.endTime}`).sort();
                  const isModified = patientProcIds.join('|') !== templateKey;
                  usedPatients.push({ id: pId, name: p.name, age: calculateAge(p.dob), bed: p.bedNumber, isModified, appts: patDeptAppts });
                }
              });

              const hasModified = usedPatients.some(up => up.isModified);
              const isUsedGlobal = usedPatients.length > 0;
              const isUsedByCurrent = usedPatients.some(up => up.id === selectedPatientId && !up.isModified);
              const isModifiedByCurrent = usedPatients.some(up => up.id === selectedPatientId && up.isModified);

              return (
                <div 
                  key={template.id} 
                  className={`p-2.5 rounded-xl border transition-all space-y-2 cursor-pointer ${
                    selectedTemplateId === template.id 
                      ? 'bg-blue-50/50 border-blue-200' 
                      : (hasModified || isModifiedByCurrent)
                        ? 'bg-amber-50/50 border-amber-100 hover:bg-amber-50'
                        : isUsedGlobal
                          ? 'bg-emerald-50/30 border-emerald-100 hover:bg-emerald-50/50'
                          : 'bg-white border-slate-100 hover:bg-slate-50'
                  }`}
                  onClick={() => handleSelectTemplate(template)}
                  style={{ marginLeft: `${indent + 20}px` }}
                >
                  <div className="flex justify-between items-start group/item">
                    <div className="flex flex-col overflow-hidden max-w-[85%] gap-0.5">
                      <div className="flex items-center gap-2">
                        {isUsedByCurrent ? (
                          <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                        ) : isModifiedByCurrent ? (
                          <AlertCircle size={14} className="text-amber-500 shrink-0" />
                        ) : isUsedGlobal ? (
                          <CheckCircle2 size={14} className={`shrink-0 ${hasModified ? 'text-amber-400' : 'text-emerald-300'}`} />
                        ) : null}
                        <span className={`font-bold text-sm truncate ${
                          (isUsedByCurrent || (isUsedGlobal && !hasModified)) ? 'text-emerald-700' : hasModified ? 'text-amber-700' : 'text-slate-700'
                        }`}>
                          {template.name}
                        </span>
                      </div>
                      
                      {isUsedGlobal && (
                        <div className="ml-[22px] space-y-1">
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-tighter">BN Đang Sử Dụng:</p>
                          {usedPatients.map(up => (
                            <div key={up.id} className="flex flex-col gap-0.5">
                              <div className="flex items-center justify-between">
                                <span className={`text-[10px] font-medium truncate ${up.isModified ? 'text-amber-600' : 'text-emerald-600'}`}>
                                  • {up.name} ({up.age}t - G:{up.bed})
                                  {up.isModified && <span className="ml-1 text-[9px] italic font-black text-amber-500">(Sửa)</span>}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    
                    <button 
                      onClick={(e) => { e.stopPropagation(); handleDeleteTemplate(template.id); }}
                      className="text-slate-300 hover:text-rose-500 transition-colors mt-0.5"
                      title="Xóa mẫu"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  {selectedTemplateId === template.id && (
                    <div className="pt-2 border-t border-slate-100 flex gap-2">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          const up = usedPatients.find(u => u.id === selectedPatientId);
                          if (up) handleSyncFromTemplate(template.id, up.appts);
                          else handleApplyTemplate(template.id);
                        }}
                        className="flex-1 px-2 py-1 bg-blue-50 text-blue-600 rounded-lg text-[9px] font-black hover:bg-blue-100 transition-colors flex items-center justify-center gap-1"
                      >
                        <RefreshCw size={10} /> Cập nhật BN
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          const up = usedPatients.find(u => u.id === selectedPatientId);
                          if (up) handleSyncToTemplate(template.id, up.appts);
                          else {
                            const patAppts = appointments.filter(a => a.patientId === selectedPatientId && a.date === currentDate && a.deptId === currentDept.id);
                            if (patAppts.length > 0) handleSyncToTemplate(template.id, patAppts);
                          }
                        }}
                        className="flex-1 px-2 py-1 bg-amber-50 text-amber-600 rounded-lg text-[9px] font-black hover:bg-amber-100 transition-colors flex items-center justify-center gap-1 disabled:opacity-50"
                        disabled={!appointments.some(a => a.patientId === selectedPatientId && a.date === currentDate && a.deptId === currentDept.id)}
                      >
                        <Save size={10} /> Cập nhật mẫu
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const handleSaveTemplateData = async (template: AppointmentTemplate, silent?: boolean) => {
    if (!db) return;
    try {
      const cleanTemplate = JSON.parse(JSON.stringify(template, (key, value) => value === undefined ? null : value));
      await setDoc(doc(db, "templates", cleanTemplate.id), cleanTemplate);
      onUpdateTemplates?.(prev => {
        const exists = prev.some(t => t.id === cleanTemplate.id);
        if (exists) return prev.map(t => t.id === cleanTemplate.id ? cleanTemplate : t);
        return [...prev, cleanTemplate];
      });
      if (!silent) alert('Lưu mẫu thành công!');
    } catch (error) {
      console.error(error);
      alert('Có lỗi xảy ra khi lưu mẫu: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const handleSaveEditedTemplate = async () => {
    if (!editingTemplate || !db) return;
    try {
      const cleanTemplate = JSON.parse(JSON.stringify(editingTemplate));
      await setDoc(doc(db, "templates", cleanTemplate.id), cleanTemplate);
      onUpdateTemplates?.(prev => prev.map(t => t.id === cleanTemplate.id ? cleanTemplate : t));
      alert('Đã lưu thay đổi mẫu!');
    } catch (error) {
      console.error("Error updating template:", error);
      alert(`Có lỗi xảy ra khi lưu mẫu: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleApplyTemplate = async (templateIdOverride?: string) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền áp dụng mẫu hoặc chỉnh sửa lịch trình ở khoa này.");
      return;
    }
    const activePatientId = selectedPatientId;
    if (!activePatientId) {
      alert("Vui lòng chọn một bệnh nhân ở danh sách bên trái trước khi áp dụng mẫu!");
      return;
    }
    const targetTplId = templateIdOverride || selectedTemplateId;
    const targetTpl = (editingTemplate && (!targetTplId || editingTemplate.id === targetTplId))
      ? editingTemplate
      : (targetTplId ? templates.find(t => t.id === targetTplId) : null) || editingTemplate;
    if (!targetTpl) {
      alert("Vui lòng chọn một mẫu lịch trình để áp dụng!");
      return;
    }

    if ((targetTpl.procedures || []).length === 0) {
      alert("Mẫu lịch trình này chưa có thủ thuật nào!");
      return;
    }

    if (onVerifyAction) {
      onVerifyAction(activePatientId, () => executeApplyTemplateForPatient(activePatientId, targetTpl));
    } else {
      executeApplyTemplateForPatient(activePatientId, targetTpl);
    }
  };

  const executeApplyTemplateForPatient = async (targetPatientId: string, templateObj: AppointmentTemplate) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền áp dụng mẫu ở khoa này.");
      return;
    }
    if (!targetPatientId || !templateObj) return;
    if (isApplyingRef.current) return;
    isApplyingRef.current = true;
    setIsApplyingTemplate(true);

    try {
      // Delete existing appointments for this patient on this date in this dept
      const existingAppts = appointments.filter(
        a => a.patientId === targetPatientId && a.date === currentDate && a.deptId === currentDept.id
      );

      const createdAppts: Appointment[] = (templateObj.procedures || []).map((tProc) => {
        let staffId: string | null = null;
        let assistant1Id: string | null = null;
        let assistant2Id: string | null = null;

        if (includeStaffInTemplate) {
          staffId = tProc.staffId || '';
          assistant1Id = tProc.assistant1Id || null;
          assistant2Id = tProc.assistant2Id || null;
        }

        const proc = procedures.find(p => p.id === tProc.procedureId) || 
          procedures.find(p => p.deptId === currentDept.id && (
            (tProc.procedureId.includes('diencham') && p.name.toLowerCase().includes('điện châm')) ||
            (tProc.procedureId.includes('thuycham') && p.name.toLowerCase().includes('thủy châm'))
          ));
        const effectiveProcId = proc ? proc.id : tProc.procedureId;

        // Lấy phương án thời lượng và khung giờ bận mới nhất từ danh mục thủ thuật
        const defaultOpt = proc?.durationOptions?.find(o => o.isDefault && !o.isDeleted) || proc?.durationOptions?.find(o => !o.isDeleted) || proc?.durationOptions?.[0];
        const targetOpt = (tProc.selectedDurationOptionId ? proc?.durationOptions?.find(o => o.id === tProc.selectedDurationOptionId && !o.isDeleted) : null) || defaultOpt;

        const mainBusyStart = targetOpt ? (targetOpt.mainBusyStart ?? 0) : (proc?.mainBusyStart ?? (tProc.mainBusyStart ?? 0));
        const mainBusyEnd = targetOpt ? (targetOpt.mainBusyEnd ?? targetOpt.durationMinutes) : (proc?.mainBusyEnd ?? proc?.busyMinutes ?? (proc?.durationMinutes ?? (tProc.mainBusyEnd ?? 0)));
        const asst1BusyStart = targetOpt ? (targetOpt.asst1BusyStart ?? 0) : (proc?.asst1BusyStart ?? (tProc.asst1BusyStart ?? 0));
        const asst1BusyEnd = targetOpt ? (targetOpt.asst1BusyEnd ?? 0) : (proc?.asst1BusyEnd ?? proc?.assistant1BusyMinutes ?? (tProc.asst1BusyEnd ?? 0));
        const asst2BusyStart = targetOpt ? (targetOpt.asst2BusyStart ?? 0) : (proc?.asst2BusyStart ?? (tProc.asst2BusyStart ?? 0));
        const asst2BusyEnd = targetOpt ? (targetOpt.asst2BusyEnd ?? 0) : (proc?.asst2BusyEnd ?? proc?.assistant2BusyMinutes ?? (tProc.asst2BusyEnd ?? 0));
        const restMinutes = targetOpt ? (targetOpt.restMinutes ?? 0) : (proc?.restMinutes ?? (tProc.restMinutes || 0));
        const allowSameAssistant = tProc.allowSameAssistant ?? (targetOpt ? (targetOpt.allowSameAssistant ?? false) : (proc?.allowSameAssistant ?? false));
        let effectiveAsst2Id = assistant2Id;
        let effectiveAsst2BusyStart = asst2BusyStart;
        let effectiveAsst2BusyEnd = asst2BusyEnd;
        let effectiveNeedsAsst2 = targetOpt ? ((targetOpt.asst2BusyEnd ?? 0) > 0) : ((asst2BusyEnd ?? 0) > 0);
        if (allowSameAssistant) {
          if (assistant1Id) effectiveAsst2Id = assistant1Id;
          effectiveAsst2BusyStart = asst1BusyStart;
          effectiveAsst2BusyEnd = asst1BusyEnd > 0 ? asst1BusyEnd : (targetOpt ? targetOpt.durationMinutes : (proc?.durationMinutes || 30));
          effectiveNeedsAsst2 = true;
        }

        const needsAssistant1 = targetOpt ? ((targetOpt.asst1BusyEnd ?? 0) > 0) : ((asst1BusyEnd ?? 0) > 0);
        const needsAssistant2 = effectiveNeedsAsst2;

        const optDur = targetOpt ? targetOpt.durationMinutes : (proc?.durationMinutes || 0);
        const calculatedEndTime = (optDur > 0 && tProc.startTime) ? addMinutesToTime(tProc.startTime, optDur) : tProc.endTime;

        let machineId = tProc.assignedMachineId || null;
        if (!machineId && proc?.requireMachine && proc.availableMachines && proc.availableMachines.length > 0) {
          machineId = proc.availableMachines[0];
        }

        const apptId = `appt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const newAppt: Appointment = {
          id: apptId,
          patientId: targetPatientId,
          templateId: templateObj.id || null,
          procedureId: effectiveProcId,
          staffId: staffId || '',
          assistant1Id: assistant1Id || null,
          assistant2Id: effectiveAsst2Id || null,
          date: currentDate,
          startTime: tProc.startTime,
          endTime: calculatedEndTime,
          deptId: currentDept.id,
          status: AppointmentStatus.PENDING,
          notes: tProc.notes || '',
          assignedMachineId: machineId,
          selectedDurationOptionId: targetOpt ? targetOpt.id : (tProc.selectedDurationOptionId || null),
          mainBusyStart,
          mainBusyEnd,
          asst1BusyStart,
          asst1BusyEnd,
          asst2BusyStart: effectiveAsst2BusyStart,
          asst2BusyEnd: effectiveAsst2BusyEnd,
          restMinutes,
          allowSameAssistant,
          needsAssistant1,
          needsAssistant2,
          updatedAt: new Date().toISOString()
        };
        return JSON.parse(JSON.stringify(newAppt, (key, value) => value === undefined ? null : value));
      });

      // 1. Optimistic state update immediately (0ms delay)
      const existingIds = new Set(existingAppts.map(a => a.id));
      const createdIds = new Set(createdAppts.map(a => a.id));
      onUpdateAppointments?.(prev => {
        const filtered = prev.filter(a => !existingIds.has(a.id) && !createdIds.has(a.id));
        return [...filtered, ...createdAppts];
      });

      // 2. Batch commit to persistent database
      const batch = writeBatch();
      existingAppts.forEach(appt => batch.delete(doc(db, "appointments", appt.id)));
      createdAppts.forEach(appt => batch.set(doc(db, "appointments", appt.id), appt));
      await batch.commit();

      setSelectedPatientId(targetPatientId);
      
      setIsLoadTemplateModalOpen(false);
      setSelectedTemplateId(null);
      setEditingTemplate(null);
      onRecheckConflicts?.();

      const pat = patients.find(p => p.id === targetPatientId);
      alert(`Đã áp dụng mẫu "${templateObj.name}" cho bệnh nhân ${pat?.name || ''} thành công!`);
    } catch (error) {
      console.error("Error applying template:", error);
      alert("Lỗi khi áp dụng mẫu lịch trình.");
    } finally {
      isApplyingRef.current = false;
      setIsApplyingTemplate(false);
    }
  };

  const handleSyncFromTemplate = async (templateId: string, associatedAppts: Appointment[]) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền đồng bộ mẫu hoặc chỉnh sửa lịch trình ở khoa này.");
      return;
    }
    if (!db || !selectedPatientId) return;

    if (onVerifyAction) {
      onVerifyAction(selectedPatientId, () => executeSyncFromTemplate(templateId, associatedAppts));
    } else {
      executeSyncFromTemplate(templateId, associatedAppts);
    }
  };

  const executeSyncFromTemplate = async (templateId: string, associatedAppts: Appointment[]) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền đồng bộ mẫu ở khoa này.");
      return;
    }
    if (isApplyingRef.current) return;
    isApplyingRef.current = true;
    setIsApplyingTemplate(true);

    try {
      const tmpl = templates.find(t => t.id === templateId);
      if (!tmpl) return;

      const createdAppts: Appointment[] = (tmpl.procedures || []).map((tProc) => {
        let staffId = tProc.staffId;
        let assistant1Id = tProc.assistant1Id;
        let assistant2Id = tProc.assistant2Id;
        const proc = procedures.find(p => p.id === tProc.procedureId);

        // Lấy phương án thời lượng và khung giờ bận mới nhất từ danh mục thủ thuật
        const defaultOpt = proc?.durationOptions?.find(o => o.isDefault && !o.isDeleted) || proc?.durationOptions?.find(o => !o.isDeleted) || proc?.durationOptions?.[0];
        const targetOpt = (tProc.selectedDurationOptionId ? proc?.durationOptions?.find(o => o.id === tProc.selectedDurationOptionId && !o.isDeleted) : null) || defaultOpt;

        const mainBusyStart = targetOpt ? (targetOpt.mainBusyStart ?? 0) : (proc?.mainBusyStart ?? (tProc.mainBusyStart ?? 0));
        const mainBusyEnd = targetOpt ? (targetOpt.mainBusyEnd ?? targetOpt.durationMinutes) : (proc?.mainBusyEnd ?? proc?.busyMinutes ?? (proc?.durationMinutes ?? (tProc.mainBusyEnd ?? 0)));
        const asst1BusyStart = targetOpt ? (targetOpt.asst1BusyStart ?? 0) : (proc?.asst1BusyStart ?? (tProc.asst1BusyStart ?? 0));
        const asst1BusyEnd = targetOpt ? (targetOpt.asst1BusyEnd ?? 0) : (proc?.asst1BusyEnd ?? proc?.assistant1BusyMinutes ?? (tProc.asst1BusyEnd ?? 0));
        const asst2BusyStart = targetOpt ? (targetOpt.asst2BusyStart ?? 0) : (proc?.asst2BusyStart ?? (tProc.asst2BusyStart ?? 0));
        const asst2BusyEnd = targetOpt ? (targetOpt.asst2BusyEnd ?? 0) : (proc?.asst2BusyEnd ?? proc?.assistant2BusyMinutes ?? (tProc.asst2BusyEnd ?? 0));
        const restMinutes = targetOpt ? (targetOpt.restMinutes ?? 0) : (proc?.restMinutes ?? (tProc.restMinutes || 0));
        const allowSameAssistant = tProc.allowSameAssistant ?? (targetOpt ? (targetOpt.allowSameAssistant ?? false) : (proc?.allowSameAssistant ?? false));
        let effectiveAsst2Id = assistant2Id;
        let effectiveAsst2BusyStart = asst2BusyStart;
        let effectiveAsst2BusyEnd = asst2BusyEnd;
        let effectiveNeedsAsst2 = targetOpt ? ((targetOpt.asst2BusyEnd ?? 0) > 0) : ((asst2BusyEnd ?? 0) > 0);
        if (allowSameAssistant) {
          if (assistant1Id) effectiveAsst2Id = assistant1Id;
          effectiveAsst2BusyStart = asst1BusyStart;
          effectiveAsst2BusyEnd = asst1BusyEnd > 0 ? asst1BusyEnd : (targetOpt ? targetOpt.durationMinutes : (proc?.durationMinutes || 30));
          effectiveNeedsAsst2 = true;
        }

        const needsAssistant1 = targetOpt ? ((targetOpt.asst1BusyEnd ?? 0) > 0) : ((asst1BusyEnd ?? 0) > 0);
        const needsAssistant2 = effectiveNeedsAsst2;

        const optDur = targetOpt ? targetOpt.durationMinutes : (proc?.durationMinutes || 0);
        const calculatedEndTime = (optDur > 0 && tProc.startTime) ? addMinutesToTime(tProc.startTime, optDur) : tProc.endTime;

        const apptId = `appt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const newAppt: Appointment = {
          id: apptId,
          patientId: selectedPatientId,
          templateId: tmpl.id,
          procedureId: tProc.procedureId,
          staffId: staffId || '',
          assistant1Id: assistant1Id || null,
          assistant2Id: effectiveAsst2Id || null,
          date: currentDate,
          startTime: tProc.startTime,
          endTime: calculatedEndTime,
          deptId: currentDept.id,
          status: AppointmentStatus.PENDING,
          notes: tProc.notes,
          assignedMachineId: tProc.assignedMachineId,
          selectedDurationOptionId: targetOpt ? targetOpt.id : (tProc.selectedDurationOptionId || null),
          mainBusyStart,
          mainBusyEnd,
          asst1BusyStart,
          asst1BusyEnd,
          asst2BusyStart: effectiveAsst2BusyStart,
          asst2BusyEnd: effectiveAsst2BusyEnd,
          restMinutes,
          allowSameAssistant,
          needsAssistant1,
          needsAssistant2,
          updatedAt: new Date().toISOString()
        };
        return JSON.parse(JSON.stringify(newAppt, (key, value) => value === undefined ? null : value));
      });

      // 1. Optimistic update
      const deletedIds = new Set(associatedAppts.map(a => a.id));
      const createdIds = new Set(createdAppts.map(a => a.id));
      onUpdateAppointments?.(prev => {
        const filtered = prev.filter(a => !deletedIds.has(a.id) && !createdIds.has(a.id));
        return [...filtered, ...createdAppts];
      });

      // 2. Batch commit
      const batch = writeBatch();
      associatedAppts.forEach(appt => batch.delete(doc(db, "appointments", appt.id)));
      createdAppts.forEach(appt => batch.set(doc(db, "appointments", appt.id), appt));
      await batch.commit();

      alert('Đã cập nhật lại lịch bệnh nhân từ mẫu!');
    } catch (error) {
      console.error("Error syncing from template:", error);
      alert(`Có lỗi xảy ra: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      isApplyingRef.current = false;
      setIsApplyingTemplate(false);
    }
  };

  const handleApplyTemplateToPatient = async (targetPatientId: string, templateId: string) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền áp dụng mẫu hoặc chỉnh sửa lịch trình ở khoa này.");
      return;
    }
    if (!db) return;

    if (onVerifyAction) {
      onVerifyAction(targetPatientId, () => executeApplyTemplateToPatient(targetPatientId, templateId));
    } else {
      executeApplyTemplateToPatient(targetPatientId, templateId);
    }
  };

  const executeApplyTemplateToPatient = async (targetPatientId: string, templateId: string) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền áp dụng mẫu ở khoa này.");
      return;
    }
    if (isApplyingRef.current) return;
    isApplyingRef.current = true;
    setIsApplyingTemplate(true);

    const template = templates.find(t => t.id === templateId);
    if (!template) {
      isApplyingRef.current = false;
      setIsApplyingTemplate(false);
      return;
    }

    try {
      // Clear existing appointments for target patient on currentDate in currentDept
      const existingAppts = appointments.filter(a => a.patientId === targetPatientId && a.date === currentDate && a.deptId === currentDept.id);

      const createdAppts: Appointment[] = (template.procedures || []).map((tProc) => {
        const proc = procedures.find(p => p.id === tProc.procedureId);
        let machineId = tProc.assignedMachineId || null;
        if (!machineId && proc?.requireMachine && proc.availableMachines && proc.availableMachines.length > 0) {
          machineId = proc.availableMachines[0];
        }

        // Lấy phương án thời lượng và khung giờ bận mới nhất từ danh mục thủ thuật
        const defaultOpt = proc?.durationOptions?.find(o => o.isDefault && !o.isDeleted) || proc?.durationOptions?.find(o => !o.isDeleted) || proc?.durationOptions?.[0];
        const targetOpt = (tProc.selectedDurationOptionId ? proc?.durationOptions?.find(o => o.id === tProc.selectedDurationOptionId && !o.isDeleted) : null) || defaultOpt;

        const mainBusyStart = targetOpt ? (targetOpt.mainBusyStart ?? 0) : (proc?.mainBusyStart ?? (tProc.mainBusyStart ?? 0));
        const mainBusyEnd = targetOpt ? (targetOpt.mainBusyEnd ?? targetOpt.durationMinutes) : (proc?.mainBusyEnd ?? proc?.busyMinutes ?? (proc?.durationMinutes ?? (tProc.mainBusyEnd ?? 0)));
        const asst1BusyStart = targetOpt ? (targetOpt.asst1BusyStart ?? 0) : (proc?.asst1BusyStart ?? (tProc.asst1BusyStart ?? 0));
        const asst1BusyEnd = targetOpt ? (targetOpt.asst1BusyEnd ?? 0) : (proc?.asst1BusyEnd ?? proc?.assistant1BusyMinutes ?? (tProc.asst1BusyEnd ?? 0));
        const asst2BusyStart = targetOpt ? (targetOpt.asst2BusyStart ?? 0) : (proc?.asst2BusyStart ?? (tProc.asst2BusyStart ?? 0));
        const asst2BusyEnd = targetOpt ? (targetOpt.asst2BusyEnd ?? 0) : (proc?.asst2BusyEnd ?? proc?.assistant2BusyMinutes ?? (tProc.asst2BusyEnd ?? 0));
        const restMinutes = targetOpt ? (targetOpt.restMinutes ?? 0) : (proc?.restMinutes ?? (tProc.restMinutes || 0));
        const allowSameAssistant = tProc.allowSameAssistant ?? (targetOpt ? (targetOpt.allowSameAssistant ?? false) : (proc?.allowSameAssistant ?? false));
        let effectiveAsst2Id = tProc.assistant2Id || null;
        let effectiveAsst2BusyStart = asst2BusyStart;
        let effectiveAsst2BusyEnd = asst2BusyEnd;
        let effectiveNeedsAsst2 = targetOpt ? ((targetOpt.asst2BusyEnd ?? 0) > 0) : ((asst2BusyEnd ?? 0) > 0);
        if (allowSameAssistant) {
          if (tProc.assistant1Id) effectiveAsst2Id = tProc.assistant1Id;
          effectiveAsst2BusyStart = asst1BusyStart;
          effectiveAsst2BusyEnd = asst1BusyEnd > 0 ? asst1BusyEnd : (targetOpt ? targetOpt.durationMinutes : (proc?.durationMinutes || 30));
          effectiveNeedsAsst2 = true;
        }

        const needsAssistant1 = targetOpt ? ((targetOpt.asst1BusyEnd ?? 0) > 0) : ((asst1BusyEnd ?? 0) > 0);
        const needsAssistant2 = effectiveNeedsAsst2;

        const optDur = targetOpt ? targetOpt.durationMinutes : (proc?.durationMinutes || 0);
        const calculatedEndTime = (optDur > 0 && tProc.startTime) ? addMinutesToTime(tProc.startTime, optDur) : tProc.endTime;

        const apptId = `appt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const newAppt: Appointment = {
          id: apptId,
          patientId: targetPatientId,
          templateId: template.id,
          procedureId: tProc.procedureId,
          staffId: tProc.staffId || '',
          assistant1Id: tProc.assistant1Id || null,
          assistant2Id: effectiveAsst2Id,
          date: currentDate,
          startTime: tProc.startTime,
          endTime: calculatedEndTime,
          deptId: currentDept.id,
          status: AppointmentStatus.PENDING,
          notes: tProc.notes || '',
          assignedMachineId: machineId,
          selectedDurationOptionId: targetOpt ? targetOpt.id : (tProc.selectedDurationOptionId || null),
          mainBusyStart,
          mainBusyEnd,
          asst1BusyStart,
          asst1BusyEnd,
          asst2BusyStart: effectiveAsst2BusyStart,
          asst2BusyEnd: effectiveAsst2BusyEnd,
          restMinutes,
          allowSameAssistant,
          needsAssistant1,
          needsAssistant2,
          updatedAt: new Date().toISOString()
        };
        return JSON.parse(JSON.stringify(newAppt, (key, value) => value === undefined ? null : value));
      });

      // 1. Optimistic update
      const existingIds = new Set(existingAppts.map(a => a.id));
      const createdIds = new Set(createdAppts.map(a => a.id));
      onUpdateAppointments?.(prev => {
        const filtered = prev.filter(a => !existingIds.has(a.id) && !createdIds.has(a.id));
        return [...filtered, ...createdAppts];
      });

      // 2. Batch commit
      const batch = writeBatch();
      existingAppts.forEach(a => batch.delete(doc(db, "appointments", a.id)));
      createdAppts.forEach(a => batch.set(doc(db, "appointments", a.id), a));
      await batch.commit();
      
      onRecheckConflicts?.();
      const patient = patients.find(p => p.id === targetPatientId);
      alert(`Đã áp dụng mẫu "${template.name}" cho bệnh nhân ${patient?.name || 'này'} thành công!`);
    } catch (error) {
      console.error("Error applying template:", error);
      alert("Lỗi khi áp dụng mẫu lịch trình.");
    } finally {
      isApplyingRef.current = false;
      setIsApplyingTemplate(false);
    }
  };

  const handleSyncToTemplate = async (templateId: string, sortedAppts: Appointment[]) => {
    if (!canEditCurrentDept) {
      alert("Bạn không có quyền chỉnh sửa mẫu ở khoa này.");
      return;
    }
    if (!db) return;
    try {
      const tmpl = templates.find(t => t.id === templateId);
      if (!tmpl) return;

      const templateProcedures: TemplateProcedure[] = sortedAppts.map(a => {
        const proc: any = {
          procedureId: a.procedureId,
          staffId: a.staffId || null,
          startTime: a.startTime,
          endTime: a.endTime,
        };
        if (a.assistant1Id !== undefined) proc.assistant1Id = a.assistant1Id;
        if (a.assistant2Id !== undefined) proc.assistant2Id = a.assistant2Id;
        if (a.notes !== undefined) proc.notes = a.notes;
        if (a.assignedMachineId !== undefined) proc.assignedMachineId = a.assignedMachineId;
        if (a.selectedDurationOptionId !== undefined) proc.selectedDurationOptionId = a.selectedDurationOptionId;
        if (a.mainBusyStart !== undefined) proc.mainBusyStart = a.mainBusyStart;
        if (a.mainBusyEnd !== undefined) proc.mainBusyEnd = a.mainBusyEnd;
        if (a.asst1BusyStart !== undefined) proc.asst1BusyStart = a.asst1BusyStart;
        if (a.asst1BusyEnd !== undefined) proc.asst1BusyEnd = a.asst1BusyEnd;
        if (a.asst2BusyStart !== undefined) proc.asst2BusyStart = a.asst2BusyStart;
        if (a.asst2BusyEnd !== undefined) proc.asst2BusyEnd = a.asst2BusyEnd;
        if (a.restMinutes !== undefined) proc.restMinutes = a.restMinutes;
        if (a.allowSameAssistant !== undefined) proc.allowSameAssistant = a.allowSameAssistant;
        else if (a.assistant1Id && a.assistant1Id === a.assistant2Id) proc.allowSameAssistant = true;
        return proc as TemplateProcedure;
      });

      const updatedTemplate = {
        ...tmpl,
        procedures: templateProcedures
      };

      const cleanTemplate = JSON.parse(JSON.stringify(updatedTemplate, (key, value) => value === undefined ? null : value));
      await setDoc(doc(db, "templates", cleanTemplate.id), cleanTemplate);
      onUpdateTemplates?.(prev => {
        const exists = prev.some(t => t.id === cleanTemplate.id);
        if (exists) return prev.map(t => t.id === cleanTemplate.id ? cleanTemplate : t);
        return [...prev, cleanTemplate];
      });

      if (editingTemplate && editingTemplate.id === cleanTemplate.id) {
        setEditingTemplate(cleanTemplate);
      }

      // Link any appointments that do not yet have this templateId
      const apptsNeedingLink = sortedAppts.filter(a => a.templateId !== cleanTemplate.id);
      if (apptsNeedingLink.length > 0) {
        const nowIso = new Date().toISOString();
        const linkBatch = writeBatch();
        const linkedMap = new Map<string, Appointment>();
        apptsNeedingLink.forEach(appt => {
          const updatedAppt = { ...appt, templateId: cleanTemplate.id, updatedAt: nowIso };
          linkedMap.set(appt.id, updatedAppt);
          linkBatch.set(doc(db, "appointments", appt.id), updatedAppt);
        });
        await linkBatch.commit();
        onUpdateAppointments?.(prev => prev.map(a => linkedMap.get(a.id) || a));
      }

      alert('Đã lưu các thay đổi vào mẫu!');
    } catch (error) {
       console.error("Error syncing to template:", error);
       alert(`Có lỗi xảy ra: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleDragStart = (e: React.MouseEvent, appt: Appointment) => {
      const isAuthorizedToEdit = canEditCurrentDept && (currentUser.role === UserRole.ADMIN || (currentUser.editableDeptIds && currentUser.editableDeptIds.includes(appt.deptId)));
      if (!isAuthorizedToEdit) return;
      e.preventDefault(); e.stopPropagation();
      const startMin = timeStringToMinutes(appt.startTime);
      const endMin = timeStringToMinutes(appt.endTime);
      setDragState({
          id: appt.id,
          startX: e.clientX,
          originalStartMin: startMin,
          currentStartMin: startMin,
          duration: endMin - startMin
      });
  };

  useEffect(() => {
      if (!dragState) return;
      const handleMouseMove = (e: MouseEvent) => {
          const deltaPixels = e.clientX - dragState.startX;
          const deltaMinutes = deltaPixels / pixelsPerMinute;
          let newStart = dragState.originalStartMin + deltaMinutes;
          const minTime = START_HOUR * 60;
          const maxTime = END_HOUR * 60 - dragState.duration;
          if (newStart < minTime) newStart = minTime;
          if (newStart > maxTime) newStart = maxTime;
          setDragState(prev => prev ? ({ ...prev, currentStartMin: newStart }) : null);
      };
      const handleMouseUp = (e: MouseEvent) => {
          if (dragState) {
              const deltaX = Math.abs(e.clientX - dragState.startX);
              // Chỉ cập nhật khi người dùng kéo thực sự (di chuyển chuột > 5px)
              if (deltaX > 5) {
                  const snappedStart = Math.round(dragState.currentStartMin / 5) * 5;
                  const newStartTime = minutesToTimeString(snappedStart);
                  const newEndTime = minutesToTimeString(snappedStart + dragState.duration);
                  const original = appointments.find(a => a.id === dragState.id);
                  if (original && original.startTime !== newStartTime) {
                      onUpdateAppointment({ ...original, startTime: newStartTime, endTime: newEndTime });
                  }
              }
          }
          setDragState(null);
      };
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      return () => {
          window.removeEventListener('mousemove', handleMouseMove);
          window.removeEventListener('mouseup', handleMouseUp);
      };
  }, [dragState, appointments, onUpdateAppointment, pixelsPerMinute]);

  const renderTimeLabels = (start = START_HOUR, end = END_HOUR) => {
    const labels = [];
    for (let i = start; i <= end; i++) {
        const left = (i - start) * 60 * pixelsPerMinute;
        labels.push(<div key={i} className="absolute top-0 h-full flex items-center text-[11px] font-extrabold text-slate-500 pl-2 select-none border-l border-slate-200/80" style={{ left }}>{i}:00</div>);
    }
    return labels;
  };

  const getBarColor = (index: number, status: string, hasWarning: boolean, hasConflict: boolean, isIndependent: boolean = false, isCurrentDept: boolean = true, isCrossDeptSupport: boolean = false) => {
      if (!isCurrentDept) {
        if (isCrossDeptSupport) {
          if (hasConflict) return `bg-rose-500 border-rose-600 text-white animate-blink shadow-[0_0_15px_rgba(244,63,94,0.55)] font-extrabold`;
          return 'bg-teal-50 border-teal-300/80 text-teal-900 font-extrabold shadow-sm shadow-teal-100/30';
        }
        return 'bg-slate-50 border-slate-250 text-slate-400 opacity-40 grayscale-[0.5]';
      }
      const opacity = isIndependent ? 'opacity-60' : '';
      if (hasConflict) return `bg-rose-500 border-rose-600 text-white animate-blink shadow-[0_0_15px_rgba(244,63,94,0.55)] font-extrabold ${isIndependent ? 'opacity-70' : ''}`;
      if (hasWarning) return `bg-amber-500 border-amber-600 text-white shadow-[0_0_15px_rgba(245,158,11,0.55)] font-extrabold ${opacity}`;
      const colors = [
        `bg-sky-50 border-sky-400/80 text-sky-950 font-extrabold shadow-sm shadow-sky-100/30 ${opacity}`, 
        `bg-amber-50 border-amber-400/80 text-amber-950 font-extrabold shadow-sm shadow-amber-100/30 ${opacity}`, 
        `bg-cyan-50 border-cyan-400/80 text-cyan-950 font-extrabold shadow-sm shadow-cyan-100/30 ${opacity}`
      ];
      return colors[index % colors.length];
  };

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 gap-2.5">
      <div className="flex items-center justify-between gap-2.5 shrink-0 w-full flex-wrap">
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Nhóm 3 nút chuyển thành dạng icon gọn gàng */}
          <div className="flex items-center gap-1.5 bg-white border border-slate-200/90 rounded-2xl p-1 shadow-2xs">
            <button 
              type="button"
              onClick={() => setActiveTab('SCHEDULING')} 
              className={`flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 cursor-pointer ${
                activeTab === 'SCHEDULING' 
                  ? 'bg-sky-500 text-white shadow-xs shadow-sky-500/30' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
              title="Chỉ định & Lịch trình"
            >
              <Calendar size={17} className={activeTab === 'SCHEDULING' ? 'text-white' : 'text-slate-600'} />
            </button>
            <button 
              type="button"
              onClick={() => setActiveTab('TEMPLATES')} 
              className={`flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 cursor-pointer ${
                activeTab === 'TEMPLATES' 
                  ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-600/30' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
              title="Quản lý mẫu"
            >
              <FolderOpen size={17} className={activeTab === 'TEMPLATES' ? 'text-white' : 'text-slate-600'} />
            </button>

            {activeTab === 'SCHEDULING' &&
              currentDept.id !== 'dept_xetnghiem' &&
              currentDept.id !== 'dept_cdha' &&
              currentDept.id !== 'dept_phcn' && (
              <>
                <div className="w-px h-5 bg-slate-200 mx-0.5" />
                <button 
                  type="button"
                  onClick={() => setIsQuickScheduleModalOpen(true)} 
                  disabled={!canEditCurrentDept}
                  className="flex items-center justify-center w-9 h-9 rounded-xl text-violet-600 hover:bg-violet-50 transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title={!canEditCurrentDept ? "Tài khoản không có quyền sắp xếp lịch ở khoa này" : "Sắp xếp lịch nhanh (Tự động sắp xếp lịch thông minh cho khoa)"}
                >
                  <Zap size={17} className="fill-violet-500 text-violet-500" />
                </button>
              </>
            )}
          </div>

          {hasUndoData && (
            <button 
              onClick={onUndoBatchLoad} 
              disabled={!canEditCurrentDept}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 rounded-2xl text-xs font-black uppercase tracking-wider transition-all shadow-2xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title={!canEditCurrentDept ? "Tài khoản không có quyền hoàn tác ở khoa này" : "Hoàn tác thao tác load hàng loạt vừa xong"}
            >
              <RotateCcw size={14} />
              <span>Hoàn tác Load</span>
            </button>
          )}
        </div>

        {/* Nút Đồng bộ giờ khám BS, Timeline nhân sự và Nhóm nút biến động/lịch sử ở góc phải */}
        <div className="flex items-center gap-2 ml-auto">
          {/* Nút Đồng bộ giờ khám BS & Giờ kết thúc (chỉ hiển thị ở khoa lâm sàng) */}
          {!isSupportDept && onOpenDoctorExamSync && (
            <>
              <button
                type="button"
                onClick={() => onOpenDoctorExamSync('TREATMENT')}
                disabled={!canEditCurrentDept}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 hover:border-emerald-300 rounded-2xl text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                title={!canEditCurrentDept ? "Tài khoản không có quyền đồng bộ giờ khám ở khoa này" : "Đồng bộ giờ khám bác sĩ (VV, KB, TK, :01/:02) từ VNPT-HIS"}
              >
                <Stethoscope size={15} className="text-emerald-600" />
                <span>Đồng bộ giờ khám</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDoctorExamSync('DISCHARGE')}
                disabled={!canEditCurrentDept}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 hover:border-rose-300 rounded-2xl text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                title={!canEditCurrentDept ? "Tài khoản không có quyền đồng bộ giờ kết thúc ở khoa này" : "Đồng bộ giờ kết thúc / ra viện (RV) từ tab Bệnh nhân kết thúc trên VNPT-HIS"}
              >
                <LogOut size={14} className="text-rose-600" />
                <span>Đồng bộ giờ kết thúc</span>
              </button>
            </>
          )}

          {/* Nút Timeline nhân sự */}
          <button
            type="button"
            onClick={() => setIsStaffTimelineModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 hover:border-sky-300 rounded-2xl text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
            title="Xem Bảng Phân Bổ Thời Gian & Timeline Bận/Rảnh Nhân Sự"
          >
            <CalendarDays size={15} className="text-sky-600" />
            <span>Timeline nhân sự</span>
          </button>

          {/* Nhóm 2 nút liền nhau gộp lại ở góc phải: Biểu tượng Lọc biến động & Lịch sử chỉnh sửa */}
          <div className="flex items-center bg-amber-50/80 border border-amber-200/90 rounded-2xl p-1 shadow-2xs">
          {/* Nút Biểu tượng Lọc biến động */}
          <button 
            type="button"
            onClick={() => {
              if (!filterModifiedOnly) {
                setSearchTerm('');
                setReferringDeptFilter('ALL');
                setProcedureFilter('ALL');
                setStaffFilter('ALL');
                setBedTypeFilters([]);
                setShowConflictedOnly(false);
                setShowNoProcedureOnly(false);
                setFilterAdmissionDate('');
                setFilterModifiedOnly(true);
              } else {
                setFilterModifiedOnly(false);
              }
            }} 
            className={`relative flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 cursor-pointer ${
              filterModifiedOnly 
                ? 'bg-amber-600 text-white shadow-xs shadow-amber-600/30' 
                : 'text-amber-700 hover:bg-amber-100/90 active:scale-95'
            }`}
            title={filterModifiedOnly ? "Đang bật: Chỉ lọc bệnh nhân có lịch biến động (Bấm để tắt)" : (deviations.length > 0 ? `Lọc bệnh nhân có lịch biến động (${deviations.length})` : "Lọc bệnh nhân có lịch biến động")}
          >
            <Filter size={16} className={filterModifiedOnly ? 'text-white' : 'text-amber-700'} />
            {deviations.length > 0 && (
              <span className={`absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full text-[9px] font-black flex items-center justify-center border-2 border-white shadow-2xs ${
                filterModifiedOnly ? 'bg-white text-amber-700 font-extrabold' : 'bg-amber-600 text-white'
              }`}>
                {deviations.length}
              </span>
            )}
          </button>

          {/* Vách ngăn giữa 2 nút */}
          <div className="w-px h-5 bg-amber-200/80 mx-0.5" />

          {/* Nút Biểu tượng Lịch sử chỉnh sửa */}
          <button 
            type="button"
            onClick={() => setIsHistoryModalOpen(true)} 
            className="relative flex items-center justify-center w-9 h-9 rounded-xl text-amber-700 hover:bg-amber-100/90 transition-all duration-200 active:scale-95 cursor-pointer"
            title={`Xem nhật ký biến động và hoàn tác chỉnh sửa${deviations.length > 0 ? ` (${deviations.length} biến động)` : ''}`}
          >
            <History size={16} className="text-amber-700" />
            {deviations.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-amber-500 text-white text-[9px] font-black rounded-full flex items-center justify-center border-2 border-white shadow-2xs animate-pulse">
                {deviations.length}
              </span>
            )}
          </button>

          {/* Vách ngăn */}
          {onSaveScheduleSnapshot && <div className="w-px h-5 bg-amber-200/80 mx-0.5" />}

          {/* Nút Lưu phiên bản (Chốt) */}
          {onSaveScheduleSnapshot && (
            <button 
              type="button"
              onClick={handleSaveSnapshot} 
              disabled={isSavingVersion || !canEditCurrentDept}
              className="relative flex items-center justify-center w-9 h-9 rounded-xl text-sky-700 hover:bg-sky-100/90 transition-all duration-200 active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title={!canEditCurrentDept ? "Tài khoản không có quyền lưu phiên bản ở khoa này" : "Lưu lại phiên bản chốt hiện tại làm mốc so sánh biến động"}
            >
              {isSavingVersion ? <Loader2 size={16} className="animate-spin text-sky-600" /> : <BookmarkCheck size={16} className="text-sky-600" />}
            </button>
          )}
        </div>
        </div>
      </div>

      {activeTab === 'SCHEDULING' && (
        <div className="flex flex-1 gap-3 overflow-hidden">
          <div className="w-[410px] flex flex-col bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden shrink-0">
            <div className="p-4 border-b border-slate-100 bg-slate-50 space-y-3 shrink-0">
               <div className="flex items-center justify-between px-1">
                   <h3 className="font-black text-slate-800 text-[13.5px] uppercase tracking-widest flex items-center gap-2">
                      <User size={17} className="text-primary animate-pulse" /> Danh sách bệnh nhân ({filteredPatients.length})
                   </h3>
                   <div className="flex gap-1">
                      {isAnyFilterActive && (
                        <button
                          type="button"
                          onClick={handleClearAllFilters}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all duration-200 active:scale-95 shadow-2xs border border-rose-200/40 cursor-pointer"
                          title="Xóa tất cả các điều kiện lọc hiện tại"
                        >
                          <X size={11} strokeWidth={3} />
                          Bỏ lọc nhanh
                        </button>
                      )}
                   </div>
               </div>
            
               <div className="flex flex-col gap-2">
                  {/* Unified Search & Filter Bar */}
                  <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm focus-within:border-primary/50 transition-all relative">
                    <div className="relative flex-1 group">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors" size={17} />
                      <input 
                        className="w-full pl-10 pr-8 py-2.5 bg-transparent outline-none text-[14px] font-bold text-slate-700 placeholder:text-slate-400" 
                        placeholder="Tìm tên, phòng, mã..." 
                        value={searchTerm} 
                        onChange={e => setSearchTerm(e.target.value)} 
                      />
                      {searchTerm && (
                        <button 
                          onClick={() => setSearchTerm('')} 
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500 p-1 rounded-lg hover:bg-slate-100 transition-all shrink-0 cursor-pointer"
                          title="Xóa tìm kiếm"
                        >
                          <X size={14} strokeWidth={2.5} />
                        </button>
                      )}
                    </div>
                    


                    <div className="relative">
                      <button 
                        onClick={() => { setIsSortMenuOpen(!isSortMenuOpen); setIsFilterMenuOpen(false); }} 
                        className={`p-2 rounded-xl transition-all flex items-center justify-center ${isSortMenuOpen || sortConfigs.length > 0 ? 'bg-amber-50 text-amber-600' : 'text-slate-400 hover:bg-slate-50'}`}
                        title="Sắp xếp"
                      >
                        <ChevronDown size={19} className={isSortMenuOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                      </button>

                      {isSortMenuOpen && (
                        <div className="absolute top-full right-0 mt-2 w-[240px] bg-white rounded-2xl shadow-xl border border-slate-100 p-3.5 z-50 flex flex-col gap-2.5 animate-in fade-in zoom-in-95 duration-200">
                          <div className="flex justify-between items-center pb-1.5 border-b border-slate-100">
                            <span className="text-[10px] font-black text-slate-800 uppercase tracking-widest">SẮP XẾP NHANH</span>
                            <button onClick={() => setIsSortMenuOpen(false)} className="text-slate-400 hover:text-rose-500 transition-colors"><X size={14}/></button>
                          </div>
                          
                          <div className="flex flex-col gap-1">
                            {[
                              { id: 'ROOM_BED', label: 'Số phòng / Giường' },
                              { id: 'ADMISSION', label: 'Thời gian vào viện' },
                              { id: 'NAME', label: 'Họ và tên bệnh nhân' }
                            ].map(item => {
                              const activeConfig = sortConfigs.find(c => c.field === item.id);
                              return (
                                <button
                                  key={item.id}
                                  onClick={() => {
                                    if (activeConfig) {
                                      const newConfigs = sortConfigs.map(c => 
                                        c.field === item.id ? { ...c, direction: c.direction === 'ASC' ? 'DESC' : 'ASC' } : c
                                      );
                                      setSortConfigs(newConfigs as any);
                                    } else {
                                      setSortConfigs([{ field: item.id as any, direction: 'ASC' }]);
                                    }
                                  }}
                                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-between ${
                                    activeConfig ? 'bg-primary/5 text-primary animate-in fade-in duration-200' : 'text-slate-600 hover:bg-slate-50'
                                  }`}
                                >
                                  <span>{item.label}</span>
                                  {activeConfig && (
                                    <span className="text-[10px] font-black uppercase tracking-wider bg-primary/10 px-1.5 py-0.5 rounded text-primary">
                                      {activeConfig.direction === 'ASC' ? 'Tăng ↗' : 'Giảm ↘'}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Quick Filters: Admission Date & Bed Type with stacked clean layout */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Ngày vào</span>
                      <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-sm focus-within:border-primary/40 transition-all h-[38px] relative">
                        <div className="flex-1 min-w-0">
                          <DateInput 
                            className="w-full bg-transparent text-[13px] font-bold text-slate-700 outline-none p-0 border-none focus:ring-0 focus:outline-none"
                            value={filterAdmissionDate}
                            onChange={val => setFilterAdmissionDate(val)}
                          />
                        </div>
                        {filterAdmissionDate && (
                          <button 
                            onClick={() => setFilterAdmissionDate('')} 
                            className="text-slate-400 hover:text-rose-500 transition-colors shrink-0 p-1 rounded-md hover:bg-slate-50 absolute right-1.5 top-1/2 -translate-y-1/2 bg-white cursor-pointer"
                            title="Xóa lọc ngày vào"
                          >
                            <X size={13} strokeWidth={2.5} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1" ref={bedDropdownRef}>
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Giường</span>
                      <div className="relative h-[38px]">
                        <button
                          type="button"
                          onClick={() => setIsBedDropdownOpen(!isBedDropdownOpen)}
                          className="w-full h-full flex items-center justify-between bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm hover:border-slate-300 focus:border-primary/40 focus:ring-1 focus:ring-primary/25 transition-all text-left cursor-pointer"
                        >
                          <span className="text-[13px] font-bold text-slate-700 truncate pr-4">
                            {getBedLabel()}
                          </span>
                          <ChevronDown size={13} className={`text-slate-400 transition-transform duration-200 shrink-0 ${isBedDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {isBedDropdownOpen && (
                          <div className="absolute top-[calc(100%+4px)] left-0 w-[180px] bg-white rounded-xl shadow-xl border border-slate-100 p-2 z-[100] flex flex-col gap-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
                            {[
                              { value: 'Nội trú', label: 'Nội trú' },
                              { value: 'Nội trú ban ngày', label: 'NT ban ngày' },
                              { value: 'Ngoại trú', label: 'Ngoại trú' },
                              { value: 'Khác', label: 'Khác' }
                            ].map(option => {
                              const isChecked = bedTypeFilters.includes(option.value);
                              return (
                                <label 
                                  key={option.value}
                                  className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors"
                                >
                                  <input 
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleToggleBedType(option.value)}
                                    className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer shrink-0"
                                  />
                                  <span className="text-xs font-bold text-slate-600 select-none">
                                    {option.label}
                                  </span>
                                </label>
                              );
                            })}
                            
                            {bedTypeFilters.length > 0 && (
                              <div className="pt-1.5 mt-0.5 border-t border-slate-100 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setBedTypeFilters([])}
                                  className="text-[10px] font-black text-rose-500 uppercase tracking-wider px-2 py-1 hover:bg-rose-50 rounded-md transition-all cursor-pointer"
                                >
                                  Xóa chọn
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
               </div>

                  {/* Tab-like Toggle for Treatment Status */}
                  <div className="flex flex-col gap-2 px-1 py-1">
                    <div className="flex bg-slate-100 p-1 rounded-xl gap-1">
                      <button 
                        onClick={() => setShowDischarged('ALL')}
                        className={`flex-1 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${showDischarged === 'ALL' ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        Tất cả
                      </button>
                      <button 
                        onClick={() => setShowDischarged('TREATING')}
                        className={`flex-1 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${showDischarged === 'TREATING' ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        Đang điều trị
                      </button>
                      <button 
                        onClick={() => setShowDischarged('DISCHARGED')}
                        className={`flex-1 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${showDischarged === 'DISCHARGED' ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        Ra viện
                      </button>
                    </div>
                  </div>

                  {/* Quick Filters for Rapid Sorting and Toggling */}
                  <div className="flex flex-wrap gap-2 py-1.5 shrink-0 border-b border-slate-100 mb-1">
                    <button
                      onClick={() => {
                        setShowNoProcedureOnly(!showNoProcedureOnly);
                        setShowConflictedOnly(false);
                        setShowUnassignedKtvOnly(false);
                        setShowHasSpecialtyOnly(false);
                      }}
                      className={`flex-1 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border flex items-center justify-center gap-1.5 ${
                        showNoProcedureOnly
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm shadow-indigo-100'
                          : 'bg-indigo-50/50 text-indigo-600 border-indigo-100 hover:bg-indigo-50'
                      }`}
                    >
                      Chưa chỉ định ({noProcedureCount})
                    </button>
                    <button
                      onClick={() => {
                        setShowConflictedOnly(!showConflictedOnly);
                        setShowNoProcedureOnly(false);
                        setShowUnassignedKtvOnly(false);
                        setShowHasSpecialtyOnly(false);
                      }}
                      className={`flex-1 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border flex items-center justify-center gap-1.5 ${
                        showConflictedOnly
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-100'
                          : 'bg-rose-50/50 text-rose-600 border-rose-100 hover:bg-rose-50'
                      }`}
                    >
                      Bị trùng/Lỗi ({issueCount})
                    </button>
                    {!isSupportDept && hasSpecialtyCount > 0 && (
                      <button
                        onClick={() => {
                          setShowHasSpecialtyOnly(!showHasSpecialtyOnly);
                          setShowNoProcedureOnly(false);
                          setShowConflictedOnly(false);
                          setShowUnassignedKtvOnly(false);
                        }}
                        className={`w-full py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border flex items-center justify-center gap-1.5 cursor-pointer ${
                          showHasSpecialtyOnly
                            ? 'bg-teal-600 text-white border-teal-600 shadow-sm shadow-teal-100'
                            : 'bg-teal-50/70 text-teal-800 border-teal-200 hover:bg-teal-50'
                        }`}
                      >
                        Có chuyên khoa ({hasSpecialtyCount})
                      </button>
                    )}
                    {isSupportDept && currentDept.id !== 'dept_xetnghiem' && currentDept.id !== 'dept_phcn' && currentDept.id !== 'dept_cdha' && (
                      <button
                        onClick={() => {
                          setShowUnassignedKtvOnly(!showUnassignedKtvOnly);
                          setShowNoProcedureOnly(false);
                          setShowConflictedOnly(false);
                          setShowHasSpecialtyOnly(false);
                        }}
                        className={`w-full py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border flex items-center justify-center gap-1.5 ${
                          showUnassignedKtvOnly
                            ? 'bg-amber-500 text-white border-amber-500 shadow-sm shadow-amber-100'
                            : 'bg-amber-50/70 text-amber-800 border-amber-200 hover:bg-amber-50'
                        }`}
                      >
                        Chờ phân KTV ({unassignedKtvCount})
                      </button>
                    )}
                  </div>

                  {isSupportDept && (
                    <div className="relative group">
                      <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors" size={12} />
                      <select 
                        className="w-full pl-9 pr-8 py-1.5 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-tight outline-none focus:border-primary/50 transition-all appearance-none shadow-sm"
                        value={referringDeptFilter}
                        onChange={e => setReferringDeptFilter(e.target.value)}
                      >
                        <option value="ALL">Tất cả khoa lâm sàng</option>
                        {clinicalDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={12} />
                    </div>
                  )}
            </div>
            
            <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1.5 scrollbar-thin">
            {filteredPatients.map(p => {
                const hasIssue = patientIdsWithIssues.has(p.id);
                const isFinOnDate = p.referrals?.find(r => {
                  const s = (r.specialty || '').toLowerCase();
                  const dId = currentDept.id.toLowerCase();
                  const dName = currentDept.name.toLowerCase();
                  return s === dId || s === dName || dName.includes(s) || s.includes(dName) ||
                         (s.includes('phcn') && dId.includes('phcn')) ||
                         (s.includes('cdha') && dId.includes('cdha')) ||
                         (s.includes('xetnghiem') && dId.includes('xetnghiem')) ||
                         (s.includes('duoc') && dId.includes('duoc')) ||
                         (dId === 'dept_phcn' && s === 'dept_phcn') ||
                         (dId === 'dept_cdha' && s === 'dept_cdha') ||
                         (dId === 'dept_xetnghiem' && s === 'dept_xetnghiem');
                })?.status === 'FINISHED';
                
                return (
                  <button key={p.id} onClick={() => setSelectedPatientId(p.id)} className={`w-full text-left p-3.5 rounded-2xl transition-all duration-200 border ${selectedPatientId === p.id ? 'bg-sky-50/50 border-sky-400 shadow-sm shadow-sky-100/50' : 'border-slate-100 hover:bg-slate-50 hover:border-slate-200'} ${hasIssue && selectedPatientId !== p.id ? 'bg-rose-50/40 border-rose-200' : ''}`}>
                      <div className="flex justify-between items-start gap-2">
                          <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                                  {p.insuranceLevel && (
                                    <div className={`shrink-0 w-3 h-4 rounded-[2px] border shadow-sm ${
                                      p.insuranceLevel === '0%' ? 'bg-rose-500 border-rose-600' :
                                      p.insuranceLevel === '80%' ? 'bg-orange-500 border-orange-600' :
                                      p.insuranceLevel === '95%' ? 'bg-lime-400 border-lime-500' :
                                      'bg-emerald-500 border-emerald-600'
                                    }`} title={`BHYT: ${p.insuranceLevel}`} />
                                  )}
                                  <span 
                                    className={`font-extrabold text-[15px] md:text-base uppercase tracking-tight leading-snug break-words transition-colors ${selectedPatientId === p.id ? 'text-sky-600' : 'text-slate-800'}`}
                                    title={p.name}
                                  >
                                      {p.name}
                                  </span>
                                  {p.note && (
                                    <div className="group/note relative shrink-0">
                                      <Plus size={12} className="text-amber-500 bg-amber-50 rounded-full border border-amber-200 cursor-help" />
                                      <div className="absolute left-full ml-1 top-0 hidden group-hover/note:block z-[100] w-48 p-2 bg-slate-800 text-white text-xs font-medium rounded-lg shadow-xl backdrop-blur-sm bg-opacity-90">
                                        {p.note}
                                      </div>
                                    </div>
                                  )}
                              </div>
                              
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5">
                                  <div className="flex items-center gap-1.5 text-sm text-slate-500 font-bold shrink-0">
                                      <span>{p.gender}</span>
                                      <span>•</span>
                                      <span>{calculateAge(p.dob)} tuổi</span>
                                  </div>
                                  <span className="text-[13px] font-extrabold px-1.5 py-0.5 rounded whitespace-nowrap text-sky-700 bg-sky-50 border border-sky-100/80">G: {p.bedNumber || 'N/A'}</span>
                                  {p.bedType && (
                                    <span className={`text-[12px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider ${
                                      p.bedType === 'Nội trú ban ngày' 
                                        ? 'bg-amber-100 text-amber-800' 
                                        : p.bedType === 'Ngoại trú'
                                        ? 'bg-blue-100 text-blue-800'
                                        : p.bedType === 'Khác'
                                        ? 'bg-purple-100 text-purple-800'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}>
                                      {p.bedType}
                                    </span>
                                  )}
                                  {p.insuranceLevel && (
                                    <span className="text-[12px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200/50">
                                      BH: {p.insuranceLevel}
                                    </span>
                                  )}
                                  {isSupportDept && currentDept.id !== 'dept_xetnghiem' && currentDept.id !== 'dept_phcn' && currentDept.id !== 'dept_cdha' && patientIdsUnassignedKtv.has(p.id) && (
                                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 border-dashed">
                                      Chờ phân KTV
                                    </span>
                                  )}
                              </div>

                              <div className="flex flex-col gap-1">
                                  <div className="text-sm text-slate-600 font-semibold flex items-center gap-1.5 whitespace-nowrap">
                                    <Clock size={14} className="text-slate-400" />
                                    <span>Vào: {new Date(p.admissionDate).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false })}</span>
                                  </div>
                                  {p.dischargeDate && (
                                    <div className="text-sm text-rose-600 font-semibold flex items-center gap-1.5 whitespace-nowrap">
                                      <Clock size={14} className="text-rose-400" />
                                      <span>Ra: {new Date(p.dischargeDate).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false })}</span>
                                    </div>
                                  )}
                              </div>
                              
                              <div className="flex flex-wrap gap-1.5 mt-2">
                                {isFinOnDate && isSupportDept && (
                                  <div className="text-[11px] font-black text-emerald-700 uppercase tracking-widest bg-emerald-50 px-2 py-0.5 border border-emerald-100 rounded-lg flex items-center gap-1">
                                    <CheckCircle2 size={13} /> Đã kết thúc
                                  </div>
                                )}
                                {(p.status === 'DISCHARGED' || p.dischargeDate) && (
                                  <div className="text-[11px] font-black text-rose-600 uppercase tracking-widest bg-rose-50 px-2 py-0.5 border border-rose-100 rounded-lg">
                                    {getPatientDischargeTag(p) || 'Đã ra viện'}
                                  </div>
                                )}
                              </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                              {hasIssue && <AlertTriangle size={19} className="text-rose-500 animate-blink shrink-0 mb-1" />}
                              <div className="grid grid-cols-3 gap-1">
                                  {(() => {
                                      const rawAppts = patientApptsMap.get(p.id) || [];
                                      const seen = new Set<string>();
                                      const uniqueAppts = rawAppts.filter(a => {
                                          if (seen.has(a.id)) return false;
                                          seen.add(a.id);
                                          return true;
                                      });
                                      return uniqueAppts.map(a => {
                                      const proc = procedures.find(pr => pr.id === a.procedureId);
                                      const procedureDeptId = proc?.deptId || a.deptId;
                                      const procDept = DEPARTMENTS.find(d => d.id === procedureDeptId);
                                      const isCurrentDeptProc = procedureDeptId === currentDept.id;
                                      const isSupportOverlayProc = !isCurrentDeptProc && !isSupportDept && procDept?.type === DepartmentType.SUPPORT;
                                      const tooltipLabel = `${proc?.name || 'Lịch trình đã xóa'}${procDept ? ` — ${procDept.name}` : ''}${a.startTime ? ` (${a.startTime})` : ''}`;
                                      const isTimeOnlyProc =
                                        procedureDeptId === 'dept_xetnghiem' ||
                                        procedureDeptId === 'dept_phcn' ||
                                        procedureDeptId === 'dept_cdha';
                                      return (proc) ? (
                                          <div
                                            key={a.id}
                                            className={`p-1 rounded-lg shadow-sm border relative flex items-center justify-center ${
                                              isCurrentDeptProc
                                                ? 'bg-white border-slate-200'
                                                : isSupportOverlayProc
                                                ? (!a.staffId && !isTimeOnlyProc
                                                    ? 'bg-amber-50 border-amber-300 border-dashed'
                                                    : 'bg-teal-50 border-teal-200')
                                                : 'bg-slate-50 border-slate-100 opacity-40 grayscale'
                                            }`}
                                            title={tooltipLabel}
                                          >
                                              <div
                                                className={`w-6 h-6 rounded flex items-center justify-center text-[12px] font-black ${
                                                  isCurrentDeptProc
                                                    ? 'bg-primary/10 text-primary'
                                                    : isSupportOverlayProc
                                                    ? (!a.staffId && !isTimeOnlyProc
                                                        ? 'bg-amber-100/70 text-amber-800'
                                                        : 'bg-teal-100/70 text-teal-800')
                                                    : 'bg-slate-100 text-slate-400'
                                                }`}
                                              >
                                                {getAbbreviation(proc?.name || '??')}
                                              </div>
                                              {a.machineShiftId && (
                                                  <div className="absolute -top-1 -right-1 bg-blue-500 text-white rounded-full p-0.5 shadow-[0_0_5px_rgba(59,130,246,0.5)] border border-white">
                                                      <Link size={8} strokeWidth={3} />
                                                  </div>
                                              )}
                                          </div>
                                       ) : null;
                                  });
                              })()}
                          </div>
                      </div>
                      </div>
                  </button>
                );
            })}
            {filteredPatients.length === 0 && (
                <div className="p-8 text-center space-y-2">
                    {filterModifiedOnly ? (
                      <div className="space-y-2">
                        <div className="text-amber-700 text-xs font-bold">Không có bệnh nhân nào có biến động</div>
                        <p className="text-[11px] text-slate-500">Mọi lịch trình của bệnh nhân trong ngày đang khớp hoàn toàn với mốc chuẩn.</p>
                        <button 
                          onClick={() => setFilterModifiedOnly(false)} 
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all"
                        >
                          Hiển thị tất cả
                        </button>
                      </div>
                    ) : (
                      <div className="text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                        Không có bệnh nhân
                      </div>
                    )}
                </div>
            )}
        </div>
      </div>

      <div className="flex-1 flex flex-col bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden relative">
        {selectedPatient ? (
          <>
            <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-slate-50/40 shrink-0">
                {/* Thẻ thông tin bệnh nhân */}
                <div className="flex flex-wrap items-center gap-3">
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-2.5 px-3.5 shadow-2xs flex flex-wrap items-center gap-3">
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-xl font-black text-slate-800 tracking-tight">
                                    {selectedPatient.name}
                                </h2>
                                <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-lg whitespace-nowrap">
                                    {selectedPatient.gender} • {calculateAge(selectedPatient.dob)} tuổi
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-xl flex items-center gap-1.5 shadow-2xs whitespace-nowrap">
                                <Bed size={13} className="text-sky-500 shrink-0" /> 
                                Giường: {selectedPatient.bedNumber} - Buồng: {selectedPatient.roomNumber || '?'}
                            </span>
                            
                            {selectedPatient.bedType && (
                                <span className={`text-xs font-bold px-2.5 py-1 rounded-xl uppercase tracking-wider shadow-2xs whitespace-nowrap border ${
                                    selectedPatient.bedType === 'Nội trú ban ngày' 
                                        ? 'bg-amber-50 text-amber-800 border-amber-200' 
                                        : selectedPatient.bedType === 'Ngoại trú'
                                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                                        : selectedPatient.bedType === 'Khác'
                                        ? 'bg-purple-50 text-purple-800 border-purple-200'
                                        : 'bg-slate-50 text-slate-700 border-slate-200'
                                }`}>
                                    {selectedPatient.bedType}
                                </span>
                            )}

                            {selectedPatient.insuranceLevel && (
                                <span className={`text-xs font-bold px-2.5 py-1 rounded-xl shadow-2xs whitespace-nowrap border flex items-center gap-1.5 ${
                                    selectedPatient.insuranceLevel === '0%' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                                    selectedPatient.insuranceLevel === '80%' ? 'bg-orange-50 text-orange-700 border-orange-200' :
                                    selectedPatient.insuranceLevel === '95%' ? 'bg-lime-50 text-lime-700 border-lime-200' :
                                    'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}>
                                    <Shield size={13} className={
                                        selectedPatient.insuranceLevel === '0%' ? 'text-rose-500' :
                                        selectedPatient.insuranceLevel === '80%' ? 'text-orange-500' :
                                        selectedPatient.insuranceLevel === '95%' ? 'text-lime-500' :
                                        'text-emerald-500'
                                    } />
                                    BHYT: {selectedPatient.insuranceLevel}
                                </span>
                            )}

                            {/* Nút Cho ra viện / Sửa giờ ra viện & Hủy ra viện */}
                            {!isSupportDept && (
                                <div className="flex items-center gap-1.5">
                                  {selectedPatient.status === 'DISCHARGED' ? (
                                    <>
                                      {(() => {
                                        const rvMismatch = getDischargeMismatchWithHis(selectedPatient);
                                        return (
                                          <button
                                            type="button"
                                            onClick={() => openDischargeModal(selectedPatient)}
                                            className={`text-xs font-bold px-2.5 py-1 rounded-xl shadow-2xs whitespace-nowrap border flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                                              rvMismatch
                                                ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 border-amber-300'
                                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border-rose-200'
                                            }`}
                                            title={rvMismatch
                                              ? `Giờ ra viện đã tích (${rvMismatch.tickedLabel}) lệch với giờ RV trên HIS (${rvMismatch.hisLabel}). Nhấn để cập nhật nhanh.`
                                              : "Chỉnh sửa ngày giờ ra viện của bệnh nhân"}
                                          >
                                            <LogOut size={13} className={rvMismatch ? "text-amber-600" : "text-rose-500"} />
                                            <span>Sửa giờ ra viện</span>
                                            {rvMismatch && (
                                              <span className="px-1.5 py-0.5 rounded-md bg-amber-200/80 text-amber-900 text-[9px] font-black uppercase">
                                                Lệch RV
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })()}
                                      <button
                                        type="button"
                                        onClick={() => handleCancelDischarge(selectedPatient)}
                                        className="text-xs font-bold px-2.5 py-1 rounded-xl shadow-2xs whitespace-nowrap border flex items-center gap-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200 cursor-pointer transition-all active:scale-95"
                                        title="Hủy trạng thái ra viện, chuyển bệnh nhân về đang điều trị"
                                      >
                                        <RotateCcw size={13} className="text-emerald-600" />
                                        <span>Hủy ra viện</span>
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openDischargeModal(selectedPatient)}
                                      className="text-xs font-bold px-2.5 py-1 rounded-xl shadow-2xs whitespace-nowrap border flex items-center gap-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800 border-rose-200 cursor-pointer transition-all active:scale-95"
                                      title="Cho bệnh nhân ra viện"
                                    >
                                      <LogOut size={13} className="text-rose-500" />
                                      <span>Cho ra viện</span>
                                    </button>
                                  )}
                                </div>
                            )}

                            {isReferralFinished && (
                                <span className="bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-xl border border-emerald-200 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider whitespace-nowrap shadow-2xs">
                                    <CheckCircle2 size={13} className="shrink-0 text-emerald-500" /> Đã xong chuyên khoa
                                </span>
                            )}

                            {/* Nút Thêm / Sửa Ghi chú */}
                            {canEditCurrentDept && (
                              <button
                                type="button"
                                onClick={handleOpenNoteModal}
                                className={`text-xs font-bold px-2.5 py-1 rounded-xl shadow-2xs whitespace-nowrap border flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                                  selectedPatient.note 
                                    ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 border-amber-300' 
                                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
                                }`}
                                title={selectedPatient.note ? "Chỉnh sửa ghi chú bệnh nhân" : "Thêm ghi chú cho bệnh nhân"}
                              >
                                {selectedPatient.note ? (
                                  <>
                                    <StickyNote size={13} className="text-amber-600" />
                                    <span>Sửa ghi chú</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus size={13} className="text-slate-600" />
                                    <span>Thêm ghi chú</span>
                                  </>
                                )}
                              </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Ghi chú bệnh nhân ở giữa nếu có */}
                {selectedPatient.note ? (
                    <div 
                      onClick={() => { if (canEditCurrentDept) handleOpenNoteModal(); }}
                      className={`flex-1 min-w-[240px] max-w-xl bg-amber-50/90 hover:bg-amber-100/90 border border-amber-200/90 rounded-2xl p-2.5 shadow-2xs flex items-center justify-between gap-3 ${canEditCurrentDept ? 'cursor-pointer group' : 'cursor-default'} transition-all`}
                      title={canEditCurrentDept ? "Nhấp để xem chi tiết hoặc chỉnh sửa ghi chú" : "Ghi chú bệnh nhân"}
                    >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <div className="p-1.5 rounded-xl bg-amber-100 text-amber-800 shrink-0 mt-0.5">
                                <StickyNote size={14} className="text-amber-700" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 mb-0.5">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">Ghi chú bệnh nhân:</span>
                                </div>
                                <p className="text-xs font-semibold text-slate-800 leading-snug line-clamp-2 break-words" title={selectedPatient.note}>
                                    {selectedPatient.note}
                                </p>
                            </div>
                        </div>
                        {canEditCurrentDept && (
                          <div className="flex items-center gap-1 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                              <button
                                  type="button"
                                  onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenNoteModal();
                                  }}
                                  className="p-1.5 text-amber-700 hover:text-amber-900 hover:bg-amber-200/60 rounded-lg transition-colors cursor-pointer"
                                  title="Chỉnh sửa ghi chú"
                              >
                                  <Edit3 size={13} />
                              </button>
                              <button
                                  type="button"
                                  onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteNote();
                                  }}
                                  className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                  title="Xóa ghi chú"
                              >
                                  <Trash2 size={13} />
                              </button>
                          </div>
                        )}
                    </div>
                ) : (
                    <div className="hidden xl:block flex-1" />
                )}

                {/* Nhóm nút thao tác bên phải dạng icon gọn gàng */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {/* Nút Sao chép lịch trình dạng icon */}
                    <button 
                      type="button" 
                      onClick={() => setIsCopyModalOpen(true)} 
                      disabled={isReferralFinished || !canEditCurrentDept}
                      className="flex items-center justify-center w-9 h-9 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-700 border border-indigo-200 rounded-xl transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-50 disabled:pointer-events-none shrink-0"
                      title={!canEditCurrentDept ? "Tài khoản không có quyền sao chép lịch trình ở khoa này" : "Sao chép lịch trình sang ngày khác"}
                    >
                        <Copy size={16} />
                    </button>

                    {/* Nút Lưu thành mẫu dạng icon */}
                    <button 
                      type="button" 
                      onClick={() => setIsSaveTemplateModalOpen(true)} 
                      disabled={isReferralFinished || patientAppointments.length === 0 || !canEditCurrentDept}
                      className="flex items-center justify-center w-9 h-9 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700 border border-emerald-200 rounded-xl transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-50 disabled:pointer-events-none shrink-0"
                      title={!canEditCurrentDept ? "Tài khoản không có quyền lưu mẫu ở khoa này" : "Lưu lịch trình hiện tại thành mẫu"}
                    >
                        <Save size={16} />
                    </button>

                    {/* Bộ điều khiển thu phóng thời gian */}
                    <div className="flex items-center bg-slate-100/90 hover:bg-slate-200/80 px-1 py-0.5 rounded-xl border border-slate-200/90 text-slate-700 h-9 shrink-0 select-none transition-all shadow-2xs">
                        <button 
                          type="button"
                          onClick={() => setPixelsPerMinute(prev => Math.max(3.0, prev - 0.5))}
                          className="w-7 h-7 flex items-center justify-center hover:bg-white rounded-lg transition-colors text-slate-600 active:scale-95 cursor-pointer"
                          title="Thu hẹp khung thời gian (Zoom out)"
                          id="zoom-out-btn"
                        >
                          <ZoomOut size={14} />
                        </button>
                        <span className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider px-1.5 whitespace-nowrap">{Math.round(pixelsPerMinute * 16.67)}%</span>
                        <button 
                          type="button"
                          onClick={() => setPixelsPerMinute(prev => Math.min(12.0, prev + 0.5))}
                          className="w-7 h-7 flex items-center justify-center hover:bg-white rounded-lg transition-colors text-slate-600 active:scale-95 cursor-pointer"
                          title="Kéo rộng khung thời gian (Zoom in)"
                          id="zoom-in-btn"
                        >
                          <ZoomIn size={14} />
                        </button>
                    </div>
                </div>
            </div>
            
            <div className="flex-1 flex flex-col overflow-hidden bg-slate-50/20">
                {!isSupportDept && (() => {
                  const specialtyAppts = patientAppointmentsWithRow.filter(a => {
                    const pr = procedures.find(p => p.id === a.procedureId);
                    const pDeptId = pr?.deptId || a.deptId;
                    const pDept = DEPARTMENTS.find(d => d.id === pDeptId);
                    return pDeptId !== currentDept.id && pDept?.type === DepartmentType.SUPPORT;
                  });
                  if (specialtyAppts.length === 0) return null;
                  return (
                    <div className="px-4 py-2 bg-teal-50/50 border-b border-teal-200/70 flex items-center gap-2 overflow-x-auto shrink-0">
                      <span className="text-[11px] font-black uppercase tracking-wider text-teal-800 whitespace-nowrap shrink-0">
                        Chuyên khoa ({specialtyAppts.length}):
                      </span>
                      {specialtyAppts.map(sa => {
                        const pr = procedures.find(p => p.id === sa.procedureId);
                        const pDeptId = pr?.deptId || sa.deptId;
                        const deptShort =
                          pDeptId === 'dept_phcn' ? 'PHCN' :
                          pDeptId === 'dept_cdha' ? 'CĐHA' :
                          pDeptId === 'dept_xetnghiem' ? 'XN' :
                          pDeptId === 'dept_duoc' ? 'Dược' :
                          (DEPARTMENTS.find(d => d.id === pDeptId)?.name || 'CK');
                        const isTimeOnlyDept =
                          pDeptId === 'dept_xetnghiem' ||
                          pDeptId === 'dept_phcn' ||
                          pDeptId === 'dept_cdha';
                        const isWaitingKtv = !isTimeOnlyDept && !sa.staffId && sa.status === 'PENDING';
                        return (
                          <button
                            key={sa.id}
                            type="button"
                            onClick={() => {
                              if (!timelineContainerRef.current) return;
                              const sMin = timeStringToMinutes(sa.startTime);
                              const targetLeft = Math.max(0, (sMin - patientTimeRange.start * 60) * pixelsPerMinute - 24);
                              const targetTop = Math.max(0, sa.rowIndex * 190 - 20);
                              timelineContainerRef.current.scrollTo({
                                left: targetLeft,
                                top: targetTop,
                                behavior: 'smooth'
                              });
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold border whitespace-nowrap shrink-0 cursor-pointer transition-all hover:shadow-xs active:scale-95 ${
                              isWaitingKtv
                                ? 'bg-amber-50 text-amber-800 border-amber-300 border-dashed hover:bg-amber-100/70'
                                : 'bg-white text-teal-900 border-teal-200 hover:bg-teal-50'
                            }`}
                            title="Nhấp để cuộn tới thẻ thủ thuật trên lịch"
                          >
                            <span className={`font-black text-[10px] uppercase px-1.5 py-0.5 rounded ${isWaitingKtv ? 'bg-amber-100 text-amber-900' : 'bg-teal-100 text-teal-800'}`}>
                              {deptShort}
                            </span>
                            <span className="font-mono text-[11px] font-extrabold">{sa.startTime}</span>
                            <span className="max-w-[180px] truncate">{pr?.name || 'Thủ thuật'}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
                {/* Unified Timeline & Detail View */}
                <div className="flex-1 relative overflow-hidden flex flex-col">
                    {(() => {
                      const timelineGridWidth = Math.max((patientTimeRange.end - patientTimeRange.start) * 60 * pixelsPerMinute + 80, 800);
                      const timelineCanvasHeight = Math.max(480, (Math.max(-1, ...patientTimelineItems.map(a => a.rowIndex)) + 1) * 190 + 100);
                      return (
                    <div ref={timelineContainerRef} className="flex-1 overflow-auto relative scrollbar-thin">
                        <div className="relative flex min-h-full" style={{ width: TIMELINE_LABEL_COL_WIDTH + timelineGridWidth }}>
                            {/* Sticky Left Column: Short Procedure Name & Time Labels */}
                            <div
                              className="sticky left-0 z-40 shrink-0 bg-white/95 backdrop-blur border-r border-slate-200/90 shadow-[3px_0_10px_rgba(15,23,42,0.04)] flex flex-col"
                              style={{ width: TIMELINE_LABEL_COL_WIDTH }}
                            >
                              <div className="h-10 sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-slate-200/80 shadow-sm flex items-center justify-center px-2">
                                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 select-none">
                                  Thủ thuật
                                </span>
                              </div>
                              <div className="py-8 relative" style={{ height: timelineCanvasHeight }}>
                                {patientTimelineItems.map((item) => {
                                  const top = item.rowIndex * 190 + 20;
                                  const cardHeight = 146;

                                  if (item.kind === 'EXAM') {
                                    const ex = item.exam;
                                    const isWeekend =
                                      ex.examKind === 'WEEKEND_SAT' ||
                                      ex.examKind === 'WEEKEND_SUN' ||
                                      !ex.isBusyBlocking ||
                                      (ex.sourceTime || '').endsWith(':01') ||
                                      (ex.sourceTime || '').endsWith(':02');
                                    const attError = getDoctorExamAttendanceConflict(ex, attendanceRecords, staff);
                                    const procConflicts = getDoctorExamProcedureConflicts(ex, activeApptsToday, procedures, patients);
                                    const hasAttError = Boolean(attError);
                                    const hasProcConflict = procConflicts.length > 0;
                                    const shortTag =
                                      ex.examKind === 'ADMISSION'
                                        ? 'VV'
                                        : ex.examKind === 'HEAD_REVIEW'
                                        ? 'TK'
                                        : ex.examKind === 'DISCHARGE'
                                        ? 'RV'
                                        : ex.examKind === 'WEEKEND_SAT'
                                        ? 'T7'
                                        : ex.examKind === 'WEEKEND_SUN'
                                        ? 'CN'
                                        : 'KB';
                                    const timeLabel = isWeekend ? ex.startTime : `${ex.startTime} - ${ex.endTime}`;
                                    const examLabel = getDoctorExamKindLabel(ex.examKind);
                                    const cardStyle = hasAttError
                                      ? 'bg-rose-50 border-rose-400 text-rose-800'
                                      : hasProcConflict
                                      ? 'bg-amber-50 border-amber-400 text-amber-900'
                                      : isWeekend
                                      ? 'bg-slate-50 border-dashed border-slate-300 text-slate-600'
                                      : ex.examKind === 'ADMISSION'
                                      ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900'
                                      : ex.examKind === 'HEAD_REVIEW'
                                      ? 'bg-violet-50/70 border-violet-300 text-violet-900'
                                      : ex.examKind === 'DISCHARGE'
                                      ? 'bg-amber-50/70 border-amber-300 text-amber-900'
                                      : 'bg-sky-50/70 border-sky-300 text-sky-900';
                                    const badgeStyle = hasAttError
                                      ? 'bg-rose-500 text-white'
                                      : hasProcConflict
                                      ? 'bg-amber-500 text-white'
                                      : isWeekend
                                      ? 'bg-slate-200 text-slate-600'
                                      : ex.examKind === 'ADMISSION'
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : ex.examKind === 'HEAD_REVIEW'
                                      ? 'bg-violet-100 text-violet-800'
                                      : ex.examKind === 'DISCHARGE'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-sky-100 text-sky-800';
                                    return (
                                      <div
                                        key={`lbl_${item.id}`}
                                        className="absolute inset-x-2 flex items-center"
                                        style={{ top, height: cardHeight }}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (!timelineContainerRef.current) return;
                                            const sMin = timeStringToMinutes(ex.startTime);
                                            const targetLeft = Math.max(0, (sMin - patientTimeRange.start * 60) * pixelsPerMinute - 24);
                                            timelineContainerRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' });
                                          }}
                                          className={`w-full rounded-xl border px-2 py-2 flex flex-col items-center justify-center gap-1 text-center shadow-2xs transition-all cursor-pointer hover:shadow-sm active:scale-[0.98] ${cardStyle}`}
                                          title={`${examLabel} (${timeLabel})\nBS: ${ex.staffName}${attError ? `\nLỖI: ${attError}` : ''}\nNhấn để cuộn tới thẻ`}
                                        >
                                          <div className="flex items-center justify-center gap-1 w-full">
                                            <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-tight leading-none ${badgeStyle}`}>
                                              {shortTag}
                                            </span>
                                            <span className="text-[9px] font-bold uppercase tracking-tight opacity-75">
                                              HIS
                                            </span>
                                          </div>
                                          <span className="text-[11px] font-extrabold leading-tight line-clamp-2 w-full">
                                            {examLabel.charAt(0).toUpperCase() + examLabel.slice(1)}
                                          </span>
                                          <span className="font-mono text-[10.5px] font-black tabular-nums leading-none whitespace-nowrap pt-0.5 border-t border-current/15 w-full">
                                            {timeLabel}
                                          </span>
                                        </button>
                                      </div>
                                    );
                                  }

                                  const appt = item.appt;
                                  const proc = procedures.find(pr => pr.id === appt.procedureId);
                                  const isDragging = dragState?.id === appt.id;
                                  const displayStart = isDragging ? minutesToTimeString(Math.round(dragState.currentStartMin)) : appt.startTime;
                                  const displayEnd = isDragging ? minutesToTimeString(Math.round(dragState.currentStartMin + dragState.duration)) : appt.endTime;
                                  const dynamicConflictDetails = allDynamicConflicts.get(appt.id) || [];
                                  const hasConflict = dynamicConflictDetails.some(c => c.level === 1);
                                  const hasWarning = dynamicConflictDetails.some(c => c.level === 2);
                                  const procDeptId = proc?.deptId || appt.deptId;
                                  const procDept = DEPARTMENTS.find(d => d.id === procDeptId);
                                  const isCrossDeptSupport = !isSupportDept && procDeptId !== currentDept.id && procDept?.type === DepartmentType.SUPPORT;
                                  const isTimeOnlySupportAppt =
                                    procDeptId === 'dept_xetnghiem' ||
                                    procDeptId === 'dept_phcn' ||
                                    procDeptId === 'dept_cdha';
                                  const isWaitingKtv = !isTimeOnlySupportAppt && !appt.staffId && appt.status === 'PENDING';
                                  const deptShortTag =
                                    procDeptId === 'dept_phcn' ? 'PHCN' :
                                    procDeptId === 'dept_cdha' ? 'CĐHA' :
                                    procDeptId === 'dept_xetnghiem' ? 'XN' :
                                    procDeptId === 'dept_duoc' ? 'Dược' :
                                    null;
                                  const abbrev = getAbbreviation(proc?.name || '??');
                                  const procName = proc?.name || 'Đã xóa';

                                  const cardStyle = hasConflict
                                    ? 'bg-rose-50 border-rose-500 text-rose-800 shadow-rose-100'
                                    : hasWarning
                                    ? 'bg-amber-50 border-amber-400 text-amber-900'
                                    : isCrossDeptSupport
                                    ? 'bg-teal-50/80 border-teal-300 text-teal-900'
                                    : isWaitingKtv
                                    ? 'bg-amber-50/50 border-dashed border-amber-400 text-amber-900'
                                    : appt.deptId === currentDept.id
                                    ? 'bg-sky-50/70 border-sky-300 text-sky-950'
                                    : 'bg-slate-50 border-slate-200 text-slate-500';
                                  const badgeStyle = hasConflict
                                    ? 'bg-rose-500 text-white'
                                    : hasWarning
                                    ? 'bg-amber-500 text-white'
                                    : isCrossDeptSupport
                                    ? 'bg-teal-100 text-teal-800'
                                    : isWaitingKtv
                                    ? 'bg-amber-100 text-amber-800'
                                    : appt.deptId === currentDept.id
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-200 text-slate-600';

                                  return (
                                    <div
                                      key={`lbl_${item.id}`}
                                      className="absolute inset-x-2 flex items-center"
                                      style={{ top, height: cardHeight }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!timelineContainerRef.current) return;
                                          const sMin = timeStringToMinutes(appt.startTime);
                                          const targetLeft = Math.max(0, (sMin - patientTimeRange.start * 60) * pixelsPerMinute - 24);
                                          timelineContainerRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' });
                                        }}
                                        className={`w-full rounded-xl border px-2 py-2 flex flex-col items-center justify-center gap-1 text-center shadow-2xs transition-all cursor-pointer hover:shadow-sm active:scale-[0.98] ${cardStyle}`}
                                        title={`${procName}${procDept ? ` — ${procDept.name}` : ''}\n${displayStart} - ${displayEnd}\nNhấn để cuộn tới thẻ`}
                                      >
                                        <div className="flex items-center justify-center gap-1 w-full">
                                          <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-black uppercase tracking-tight leading-none ${badgeStyle}`}>
                                            {abbrev}
                                          </span>
                                          {isCrossDeptSupport && deptShortTag && (
                                            <span className={`text-[9px] font-black uppercase leading-none ${hasConflict ? 'text-rose-700' : 'text-teal-700'}`}>
                                              {deptShortTag}
                                            </span>
                                          )}
                                          {hasConflict && (
                                            <AlertCircle size={12} className="text-rose-600 shrink-0" />
                                          )}
                                        </div>
                                        <span className="text-[11px] font-extrabold leading-tight line-clamp-2 w-full">
                                          {procName}
                                        </span>
                                        <span className="font-mono text-[10.5px] font-black tabular-nums leading-none whitespace-nowrap pt-0.5 border-t border-current/15 w-full">
                                          {displayStart} - {displayEnd}
                                        </span>
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Right Timeline Grid */}
                            <div className="relative shrink-0" style={{ width: timelineGridWidth }}>
                            <div className="h-10 sticky top-0 bg-white/95 backdrop-blur z-30 border-b border-slate-200/80 shadow-sm">
                              {renderTimeLabels(patientTimeRange.start, patientTimeRange.end)}
                            </div>
                            
                            <div 
                                className="py-8 relative z-10 px-4" 
                                style={{ height: timelineCanvasHeight }}
                            >
                                {/* Subtle horizontal row guide lines */}
                                {patientTimelineItems.map((guideItem) => (
                                  <div
                                    key={`guide_${guideItem.id}`}
                                    className="absolute inset-x-0 border-b border-slate-100 pointer-events-none"
                                    style={{ top: guideItem.rowIndex * 190 + 188 }}
                                  />
                                ))}
                                {patientTimelineItems.map((item, idx) => {
                                    if (item.kind === 'EXAM') {
                                      const ex = item.exam;
                                      const isWeekend =
                                        ex.examKind === 'WEEKEND_SAT' ||
                                        ex.examKind === 'WEEKEND_SUN' ||
                                        !ex.isBusyBlocking ||
                                        (ex.sourceTime || '').endsWith(':01') ||
                                        (ex.sourceTime || '').endsWith(':02');
                                      const startMin = timeStringToMinutes(ex.startTime);
                                      const left = (startMin - patientTimeRange.start * 60) * pixelsPerMinute;
                                      const top = item.rowIndex * 190 + 20;
                                      const cardWidth = 460;
                                      const cardHeight = 146;
                                      const attError = getDoctorExamAttendanceConflict(ex, attendanceRecords, staff);
                                      const procConflicts = getDoctorExamProcedureConflicts(ex, activeApptsToday, procedures, patients);
                                      const hasAttError = Boolean(attError);
                                      const hasProcConflict = procConflicts.length > 0;
                                      const examAlerts: Array<{ level: 1 | 2; message: string }> = [];
                                      if (attError) examAlerts.push({ level: 1, message: attError });
                                      procConflicts.forEach(pc => examAlerts.push({ level: 2, message: pc.message }));

                                      const shortTag =
                                        ex.examKind === 'ADMISSION'
                                          ? 'VV'
                                          : ex.examKind === 'HEAD_REVIEW'
                                          ? 'TK'
                                          : ex.examKind === 'DISCHARGE'
                                          ? 'RV'
                                          : ex.examKind === 'WEEKEND_SAT'
                                          ? 'T7 :01'
                                          : ex.examKind === 'WEEKEND_SUN'
                                          ? 'CN :02'
                                          : 'KB';

                                      const borderCls = hasAttError
                                        ? 'border-rose-500 ring-rose-500/10'
                                        : hasProcConflict
                                        ? 'border-amber-500 ring-amber-500/10'
                                        : isWeekend
                                        ? 'border-dashed border-slate-300 bg-slate-50/70'
                                        : ex.examKind === 'ADMISSION'
                                        ? 'border-indigo-500 shadow-indigo-100/50'
                                        : ex.examKind === 'HEAD_REVIEW'
                                        ? 'border-violet-500 shadow-violet-100/50'
                                        : ex.examKind === 'DISCHARGE'
                                        ? 'border-amber-500 shadow-amber-100/50'
                                        : 'border-sky-500 shadow-sky-100/50';

                                      const headerCls = hasAttError
                                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                                        : hasProcConflict
                                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                                        : isWeekend
                                        ? 'bg-slate-100 border-slate-200 text-slate-600'
                                        : ex.examKind === 'ADMISSION'
                                        ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                                        : ex.examKind === 'HEAD_REVIEW'
                                        ? 'bg-violet-50 border-violet-200 text-violet-900'
                                        : ex.examKind === 'DISCHARGE'
                                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                                        : 'bg-sky-50 border-sky-200 text-sky-900';

                                      const examDeptName = DEPARTMENTS.find(d => d.id === ex.deptId)?.name || currentDept.name;
                                      const displayTitle = getDoctorExamKindLabel(ex.examKind).toUpperCase();
                                      const timeLabel = isWeekend ? ex.startTime : `${ex.startTime} - ${ex.endTime}`;

                                      return (
                                        <div key={item.id} className="absolute flex items-start gap-3.5" style={{ top, left, zIndex: 18 }}>
                                          <div className="relative shrink-0">
                                            <div
                                              className={`rounded-2xl border-2 shadow-lg flex flex-col overflow-hidden transition-all bg-white cursor-default ${borderCls}`}
                                              style={{ width: cardWidth, height: cardHeight }}
                                              title={`${attError ? `LỖI: ${attError}\n` : ''}${displayTitle}\nBS: ${ex.staffName}\nGiờ gốc HIS: ${ex.sourceTime} (${formatDate(ex.sourceDate)})${ex.hisRecordId ? `\nSố phiếu: ${ex.hisRecordId}` : ''}${isWeekend ? '\nPhiếu cuối tuần — chỉ biểu thị, không chặn giờ' : `\nChặn giờ BS: ${ex.startTime}–${ex.endTime} (${ex.durationMinutes}p)${(ex.examKind === 'ADMISSION' || ex.examKind === 'DAILY') ? '\nChặn trước — thủ thuật phải thực hiện sau giờ khám này' : ''}${ex.examKind === 'DISCHARGE' ? '\nChặn sau — thủ thuật phải xong trước giờ khám ra viện này' : ''}`}${ex.note ? `\nGhi chú: ${ex.note}` : ''}`}
                                            >
                                              <div className={`px-3 py-1.5 flex items-center justify-between border-b ${headerCls}`}>
                                                <div className="flex items-center gap-2 overflow-hidden mr-1">
                                                  <span className="font-black text-sm uppercase tracking-tighter shrink-0">{timeLabel}</span>
                                                  <div className="w-px h-3.5 bg-current opacity-25" />
                                                  <span className="font-extrabold text-base truncate uppercase tracking-tight">{displayTitle}</span>
                                                </div>
                                                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black border shrink-0 ${
                                                  isWeekend
                                                    ? 'bg-white text-slate-500 border-dashed border-slate-300'
                                                    : 'bg-white/90 text-indigo-700 border-indigo-200'
                                                }`}>
                                                  HIS · {shortTag}
                                                </span>
                                              </div>

                                              <div className="p-2.5 flex flex-col gap-1.5 flex-1 justify-between overflow-hidden">
                                                <div className="flex flex-col gap-1 overflow-hidden">
                                                  <div className="flex items-center gap-2 text-[16px] font-black truncate text-slate-800">
                                                    <User size={18} className="text-slate-400 shrink-0" />
                                                    <span>{ex.staffName}</span>
                                                  </div>
                                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 ml-6 text-[12px] font-semibold text-slate-500">
                                                    <span className="font-mono">HIS: {ex.sourceTime}</span>
                                                    {ex.sourceDate !== ex.date && (
                                                      <span className="text-amber-600">(ghi {formatDate(ex.sourceDate).slice(0, 5)})</span>
                                                    )}
                                                    {ex.hisRecordId && (
                                                      <span className="font-mono text-slate-400 truncate max-w-[180px]">#{ex.hisRecordId}</span>
                                                    )}
                                                  </div>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-1.5 mt-auto">
                                                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-50 text-slate-700 border border-slate-100 text-[13.5px] font-black uppercase tracking-wider truncate max-w-[310px] shadow-sm">
                                                    <Building2 size={15} className="text-slate-500" /> {examDeptName}
                                                  </div>
                                                  {isWeekend ? (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-100 text-slate-500 border border-dashed border-slate-300 text-[11px] font-bold">
                                                      Không chặn giờ
                                                    </span>
                                                  ) : (
                                                    <>
                                                      {(ex.examKind === 'ADMISSION' || ex.examKind === 'DAILY') && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                                                          <Lock size={11} /> Chặn trước
                                                        </span>
                                                      )}
                                                      {ex.examKind === 'DISCHARGE' && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                                                          <Lock size={11} /> Chặn sau
                                                        </span>
                                                      )}
                                                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 text-[11px] font-bold">
                                                        {ex.durationMinutes}p
                                                      </span>
                                                    </>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                          </div>

                                          {examAlerts.length > 0 && (
                                            <div className="flex flex-col gap-1.5 min-w-[260px] max-w-[390px] shrink-0 pt-0.5">
                                              {examAlerts.map((al, aIdx) => (
                                                <div
                                                  key={aIdx}
                                                  className={`flex items-start gap-2 px-3 py-1.5 rounded-xl border shadow-sm ${
                                                    al.level === 1
                                                      ? 'bg-rose-50/95 border-rose-300 text-rose-800'
                                                      : 'bg-amber-50/95 border-amber-300 text-amber-900'
                                                  }`}
                                                >
                                                  <AlertCircle size={16} className={`shrink-0 mt-0.5 ${al.level === 1 ? 'text-rose-600' : 'text-amber-600'}`} />
                                                  <span className="text-[13px] font-bold leading-snug break-words">{al.message}</span>
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    }

                                    const appt = { ...item.appt, rowIndex: item.rowIndex };
                                    const proc = procedures.find(pr => pr.id === appt.procedureId);
                                    const staffMember = staff.find(s => s.id === appt.staffId);
                                    const isDragging = dragState?.id === appt.id;
                                    const startMin = isDragging ? dragState.currentStartMin : timeStringToMinutes(appt.startTime);
                                    const endMin = isDragging ? (dragState.currentStartMin + dragState.duration) : timeStringToMinutes(appt.endTime);
                                    const duration = endMin - startMin;
                                    const left = (startMin - patientTimeRange.start * 60) * pixelsPerMinute;
                                    const durationWidth = duration * pixelsPerMinute;
                                    const cardWidth = 460;
                                    const cardHeight = 146;
                                    const dynamicConflictDetails = allDynamicConflicts.get(appt.id) || [];
                                    const hasConflict = dynamicConflictDetails.some(c => c.level === 1);
                                    const hasWarning = dynamicConflictDetails.some(c => c.level === 2);
                                    const restMinutes = proc?.restMinutes || 0;
                                    const restWidth = restMinutes * pixelsPerMinute;
                                    const top = appt.rowIndex * 190 + 20;
                                    const procDeptId = proc?.deptId || appt.deptId;
                                    const procDept = DEPARTMENTS.find(d => d.id === procDeptId);
                                    const isCrossDeptSupport = !isSupportDept && procDeptId !== currentDept.id && procDept?.type === DepartmentType.SUPPORT;
                                    const canEdit = canEditCurrentDept && (currentUser.role === UserRole.ADMIN || (currentUser.editableDeptIds && currentUser.editableDeptIds.includes(appt.deptId)));
                                    const isAuthorizedCard = canEdit;
                                    const isTimeOnlySupportAppt =
                                      procDeptId === 'dept_xetnghiem' ||
                                      procDeptId === 'dept_phcn' ||
                                      procDeptId === 'dept_cdha';
                                    
                                    return (
                                        <div key={appt.id} className="absolute flex items-start gap-3.5" style={{ top, left, zIndex: isDragging ? 50 : 20 }}>
                                            {/* Card Container */}
                                            <div className="relative shrink-0">
                                                <div 
                                                    className={`rounded-2xl border-2 shadow-lg flex flex-col overflow-hidden transition-all bg-white ${isDragging ? 'cursor-grabbing scale-105 shadow-2xl ring-4 ring-primary/20' : (isAuthorizedCard ? 'cursor-pointer hover:shadow-xl hover:-translate-y-0.5' : 'cursor-default')} ${hasConflict ? 'border-rose-500 ring-rose-500/10' : hasWarning ? 'border-amber-500 ring-amber-500/10' : (!isTimeOnlySupportAppt && !staffMember && appt.status === 'PENDING' ? 'border-dashed border-amber-400 bg-amber-50/20' : (appt.deptId === currentDept.id ? 'border-sky-500 shadow-sky-100/50' : (isCrossDeptSupport ? 'border-teal-300 shadow-teal-100/40' : (isAuthorizedCard ? 'border-sky-300 opacity-95' : 'border-slate-200 opacity-40 grayscale blur-[0.7px] pointer-events-none'))))}`} 
                                                    style={{ width: cardWidth, height: cardHeight }} 
                                                    onClick={() => !isReferralFinished && isAuthorizedCard && onBookAppointment(selectedPatient.id, appt)} 
                                                    onMouseDown={(e) => !isReferralFinished && isAuthorizedCard && handleDragStart(e, appt)}
                                                >
                                                    <div className={`px-3 py-1.5 flex items-center justify-between border-b ${getBarColor(idx, appt.status, hasWarning, hasConflict, proc?.isIndependent, appt.deptId === currentDept.id, isCrossDeptSupport)}`}>
                                                       <div className="flex items-center gap-2 overflow-hidden mr-1">
                                                          <span className="font-black text-sm uppercase tracking-tighter shrink-0">{appt.startTime} - {appt.endTime}</span>
                                                          <div className="w-px h-3.5 bg-white/30" />
                                                          <span className="font-extrabold text-base truncate uppercase tracking-tight">{proc?.name || 'Lịch trình đã xóa'}</span>
                                                       </div>
                                                       <div className="flex items-center gap-1 shrink-0">
                                                          {!isReferralFinished && canEdit && (
                                                             <button
                                                                id={`delete-btn-${appt.id}`}
                                                                onClick={(e) => {
                                                                   e.stopPropagation();
                                                                   if (window.confirm(`Bạn có chắc chắn muốn xóa lịch trình "${proc?.name || 'không tên'}" này không?`)) {
                                                                      onDeleteAppointment(appt.id);
                                                                   }
                                                                }}
                                                                onMouseDown={(e) => {
                                                                   e.stopPropagation();
                                                                }}
                                                                className="p-1 rounded-full text-white/80 hover:text-white hover:bg-black/15 transition-all cursor-pointer"
                                                                title="Xóa nhanh lịch trình"
                                                             >
                                                                <Trash2 size={15} />
                                                             </button>
                                                          )}
                                                       </div>
                                                    </div>

                                                    {/* Content Details */}
                                                    <div className="p-2.5 flex flex-col gap-1.5 flex-1 justify-between overflow-hidden">
                                                       {isTimeOnlySupportAppt ? (
                                                         <div className="flex items-center gap-2 text-[15px] font-extrabold text-slate-700 truncate">
                                                           <Clock size={16} className="text-sky-500 shrink-0" />
                                                           <span>{appt.startTime} - {appt.endTime}</span>
                                                         </div>
                                                       ) : (
                                                         <div className="flex flex-col gap-1 overflow-hidden">
                                                            <div className={`flex items-center gap-2 text-[16px] font-black truncate ${!staffMember && appt.status === 'PENDING' ? 'text-amber-700' : 'text-slate-800'}`}>
                                                               <User size={18} className={!staffMember && appt.status === 'PENDING' ? 'text-amber-500 shrink-0' : 'text-slate-400 shrink-0'} />
                                                               {staffMember?.name || (appt.status === 'PENDING' ? 'Chờ phân KTV' : 'Chưa phân công')}
                                                            </div>
                                                            {!staffMember && appt.orderedByStaffName && (
                                                              <div className="text-[12px] font-semibold text-slate-500 ml-6 truncate">
                                                                BS chỉ định: {appt.orderedByStaffName}
                                                              </div>
                                                            )}
                                                            {(appt.assistant1Id || appt.assistant2Id) && (
                                                              <div className="flex flex-wrap gap-x-2.5 gap-y-1 ml-5">
                                                                {appt.assistant1Id && <span className="text-[14px] font-extrabold text-slate-650 bg-slate-100/80 px-2 py-0.5 rounded-lg truncate max-w-[210px]" title={"Phụ 1: " + (staff.find(s => s.id === appt.assistant1Id)?.name || "")}>Phụ 1: {staff.find(s => s.id === appt.assistant1Id)?.name}</span>}
                                                                {appt.assistant2Id && <span className="text-[14px] font-extrabold text-slate-650 bg-slate-100/80 px-2 py-0.5 rounded-lg truncate max-w-[210px]" title={"Phụ 2: " + (staff.find(s => s.id === appt.assistant2Id)?.name || "")}>Phụ 2: {staff.find(s => s.id === appt.assistant2Id)?.name}</span>}
                                                              </div>
                                                            )}
                                                         </div>
                                                       )}

                                                       <div className="flex flex-wrap gap-1.5 mt-auto">
                                                          {!isTimeOnlySupportAppt && appt.assignedMachineId && (
                                                             <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 text-[13.5px] font-black uppercase tracking-wider shadow-sm">
                                                                <Cpu size={15} className="text-indigo-500" /> {appt.assignedMachineId}
                                                             </div>
                                                          )}
                                                          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-50 text-slate-700 border border-slate-100 text-[13.5px] font-black uppercase tracking-wider truncate max-w-[310px] shadow-sm">
                                                             <Building2 size={15} className="text-slate-500" /> {DEPARTMENTS.find(d => d.id === (proc?.deptId || appt.deptId))?.name}
                                                          </div>
                                                          {appt.status === 'COMPLETED' && (appt.deptId === 'dept_cdha' || appt.deptId === 'dept_xetnghiem') && (
                                                             <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 text-[13.5px] font-black uppercase tracking-wider shadow-sm">
                                                                <Clock size={15} className="text-emerald-500" /> Thực hiện lúc: {appt.endTime}
                                                             </div>
                                                          )}
                                                       </div>
                                                    </div>
                                                </div>

                                                {/* Rest Time Visualizer */}
                                                {restMinutes > 0 && (
                                                    <div 
                                                        className="absolute rounded-r-xl border-y border-r border-dashed border-slate-300 bg-slate-100/30 flex items-center justify-center overflow-hidden -z-10 pointer-events-none"
                                                        style={{ left: cardWidth - 2, width: restWidth + 2, height: cardHeight, top: 0 }}
                                                    >
                                                        <div className="whitespace-nowrap text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">
                                                           Nghỉ {restMinutes}p
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Conflict Alerts Area - Outside next to the card (split into columns of max 3 warnings each) */}
                                            {dynamicConflictDetails.length > 0 && (() => {
                                                const conflictChunks: typeof dynamicConflictDetails[] = [];
                                                for (let i = 0; i < dynamicConflictDetails.length; i += 3) {
                                                    conflictChunks.push(dynamicConflictDetails.slice(i, i + 3));
                                                }
                                                return (
                                                    <div className="flex items-start gap-2.5 pointer-events-auto shrink-0 pt-0.5">
                                                        {conflictChunks.map((chunk, colIdx) => (
                                                            <div key={colIdx} className="flex flex-col gap-1.5 min-w-[260px] max-w-[390px] shrink-0">
                                                                {chunk.map((c, mIdx) => {
                                                                    const isLevel1 = c.level === 1;
                                                                    return (
                                                                        <div 
                                                                            key={mIdx} 
                                                                            className={`flex items-start gap-2 px-3 py-1.5 rounded-xl border shadow-sm transition-all ${
                                                                                isLevel1 
                                                                                    ? 'bg-rose-50/95 border-rose-300 text-rose-800' 
                                                                                    : 'bg-amber-50/95 border-amber-300 text-amber-900'
                                                                            }`}
                                                                        >
                                                                            <AlertCircle size={16} className={`shrink-0 mt-0.5 ${isLevel1 ? 'text-rose-600' : 'text-amber-600'}`} /> 
                                                                            <span className="text-[13px] font-bold leading-snug break-words">
                                                                                {c.message}
                                                                            </span>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        ))}
                                                    </div>
                                                );
                                            })()}
                                        </div>
                                    );
                                })}
                            </div>
                            </div>
                        </div>
                    </div>
                      );
                    })()}

                    {/* Nút Thêm chỉ định / Tải mẫu phóng to (ẩn tại Xét nghiệm, CĐHA, PHCN vì đồng bộ hoàn toàn qua Extension) */}
                    {selectedPatient &&
                      currentDept.id !== 'dept_xetnghiem' &&
                      currentDept.id !== 'dept_cdha' &&
                      currentDept.id !== 'dept_phcn' && (
                      <div className="absolute bottom-6 right-6 z-40 pointer-events-auto">
                        {isSupportDept ? (
                          <button 
                            type="button"
                            onClick={() => onBookAppointment(selectedPatient.id)} 
                            disabled={isReferralFinished || !canEditCurrentDept} 
                            className={`flex items-center gap-2 px-5 h-12 rounded-2xl shadow-xl hover:shadow-2xl transition-all active:scale-95 cursor-pointer font-bold text-sm select-none disabled:opacity-50 disabled:pointer-events-none ${
                              isReferralFinished || !canEditCurrentDept 
                                ? "bg-slate-200 text-slate-500 border border-slate-300 shadow-none" 
                                : "bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/25 border border-amber-400"
                            }`}
                            title={!canEditCurrentDept ? "Tài khoản không có quyền thêm chỉ định ở khoa này" : (isReferralFinished ? 'Đã khóa chỉ định' : 'Xếp lịch trình')}
                          >
                            {isReferralFinished || !canEditCurrentDept ? <Lock size={18} /> : <Plus size={20} className="stroke-[2.5]" />}
                            <span>{!canEditCurrentDept ? "Chỉ xem" : (isReferralFinished ? 'Đã khóa chỉ định' : 'Xếp lịch trình')}</span>
                          </button>
                        ) : (
                          <div className={`flex items-center rounded-2xl shadow-xl hover:shadow-2xl overflow-hidden border transition-all select-none ${
                            isReferralFinished || !canEditCurrentDept 
                              ? "bg-slate-100 border-slate-200 opacity-60 shadow-none pointer-events-none" 
                              : "bg-primary border-primary/40 shadow-primary/25 hover:shadow-primary/35"
                          }`}>
                            <button 
                              type="button" 
                              onClick={() => onBookAppointment(selectedPatient.id)} 
                              disabled={isReferralFinished || !canEditCurrentDept}
                              className="flex items-center gap-2 px-5 h-12 bg-primary hover:bg-primary/90 text-white font-bold text-sm tracking-wide transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                              title={!canEditCurrentDept ? "Tài khoản không có quyền thêm chỉ định ở khoa này" : "Thêm chỉ định điều trị mới"}
                            >
                                <Plus size={20} className="stroke-[2.5]" />
                                <span>Thêm chỉ định</span>
                            </button>
                            <button 
                              type="button" 
                              onClick={() => setIsLoadTemplateModalOpen(true)} 
                              disabled={isReferralFinished || !canEditCurrentDept}
                              className="flex items-center justify-center w-11 h-12 bg-primary hover:bg-primary/90 text-white/90 hover:text-white border-l border-white/25 transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:pointer-events-none" 
                              title={!canEditCurrentDept ? "Tài khoản không có quyền tải mẫu ở khoa này" : "Tải từ mẫu lịch trình có sẵn"}
                            >
                                <ChevronDown size={18} />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                </div>

                {/* Templates & Synchronization Warnings Area */}
                {templateDifferences.length > 0 && (
                  <div className="shrink-0 bg-white border-t border-slate-200 p-4 space-y-3 shadow-[0_-4px_12px_rgba(0,0,0,0.03)] z-40">
                    {templateDifferences.map(diff => (
                       <div key={diff.templateId} className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
                         <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
                               <AlertTriangle className="text-amber-500" size={24} />
                            </div>
                            <div>
                              <h4 className="font-bold text-amber-800 text-sm">Khác biệt so với mẫu "{diff.templateName}"</h4>
                              <p className="text-xs text-amber-700 mt-0.5 font-medium">Lịch hiện tại của bệnh nhân đã thay đổi so với cấu hình mẫu gốc.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-2 shrink-0">
                            <button 
                              onClick={() => handleSyncFromTemplate(diff.templateId, diff.appointments)}
                              disabled={!canEditCurrentDept}
                              className="px-4 py-2 bg-white border border-amber-200 text-amber-700 hover:bg-amber-100 rounded-xl text-xs font-bold transition-all shadow-sm disabled:opacity-50 disabled:pointer-events-none"
                            >
                              Cập nhật từ mẫu
                            </button>
                            <button 
                              onClick={() => handleSyncToTemplate(diff.templateId, diff.appointments)}
                              disabled={!canEditCurrentDept}
                              className="px-4 py-2 bg-amber-500 text-white hover:bg-amber-600 rounded-xl text-xs font-bold shadow-lg shadow-amber-200 transition-all disabled:opacity-50 disabled:pointer-events-none"
                            >
                              Lưu vào mẫu
                            </button>
                         </div>
                       </div>
                    ))}
                  </div>
                )}
            </div>

            <CopyRangeModal 
              isOpen={isCopyModalOpen} 
              onClose={() => setIsCopyModalOpen(false)} 
              onConfirm={(start, end, selectedIds) => {
                onCopyToDateRange(selectedPatient.id, currentDate, start, end, selectedIds);
                setIsCopyModalOpen(false);
              }}
              sourceDate={currentDate}
              patientName={selectedPatient.name}
              procedureCount={patientAppointments.length}
              appointmentsToCopy={patientAppointments}
              procedures={procedures}
              attendanceRecords={attendanceRecords}
              deptId={currentDept.id}
            />



            {/* Save Template Modal */}
            {isSaveTemplateModalOpen && (
              <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl shadow-xl w-full max-w-md overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                    <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                      <Save size={20} className="text-emerald-500" />
                      Lưu mẫu lịch trình
                    </h3>
                    <button onClick={() => setIsSaveTemplateModalOpen(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                      <X size={20} />
                    </button>
                  </div>
                  <div className="p-6 space-y-4">
                    <p className="text-sm text-slate-600 font-medium">
                      Lưu các lịch trình hiện tại của bệnh nhân thành một mẫu để sử dụng lại sau này.
                    </p>
                    
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">Tên mẫu</label>
                      <input
                        type="text"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all placeholder:text-slate-400"
                        placeholder="VD: Mẫu nội soi dạ dày..."
                        autoFocus
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">Thư mục / Nhóm</label>
                      <div className="relative">
                        <select
                          value={templateGroup}
                          onChange={(e) => setTemplateGroup(e.target.value)}
                          className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all appearance-none pr-10"
                        >
                          <option value="">-- Chọn thư mục --</option>
                          {existingFolders.map(folder => (
                            <option key={folder} value={folder}>{folder}</option>
                          ))}
                          <option value="NEW">+ Thêm thư mục mới...</option>
                        </select>
                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                          <ChevronDown size={18} />
                        </div>
                      </div>
                    </div>

                    {templateGroup === 'NEW' && (
                      <div className="animate-in fade-in slide-in-from-top-2 duration-300">
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">Tên thư mục mới</label>
                        <input
                          type="text"
                          value={newGroupName}
                          onChange={(e) => setNewGroupName(e.target.value)}
                          className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-medium focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all"
                          placeholder="VD: Nhóm A / Tổ 1..."
                        />
                      </div>
                    )}
                  </div>
                  <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
                    <Button variant="secondary" onClick={() => setIsSaveTemplateModalOpen(false)}>Hủy</Button>
                    <Button onClick={handleSaveTemplate} disabled={!templateName.trim() || (templateGroup === 'NEW' && !newGroupName.trim())} className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-200">
                      Lưu mẫu
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Load Template Modal */}
            {isLoadTemplateModalOpen && (
              <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
                <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
                    <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                      <FolderOpen size={20} className="text-blue-500" />
                      Kho mẫu lịch trình ({currentDept.name})
                    </h3>
                    <button onClick={() => setIsLoadTemplateModalOpen(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                      <X size={20} />
                    </button>
                  </div>
                  
                  <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
                    {/* Template List */}
                    <div className="w-full md:w-1/3 border-r border-slate-100 flex flex-col bg-slate-50/50">
                      <div className="p-4 border-b border-slate-100 font-medium text-slate-700 flex justify-between items-center bg-white shadow-sm z-10 sticky top-0">
                        <span className="text-xs font-black uppercase tracking-widest text-slate-500">Các Mẫu Trong Nhóm</span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setIsTemplateSortDesc(!isTemplateSortDesc)}
                            className="p-1.5 hover:bg-slate-100 text-slate-500 rounded-lg transition-colors flex items-center gap-1 text-[10px] font-black uppercase"
                            title="Sắp xếp"
                          >
                            Sắp xếp
                            <ChevronDown size={14} className={`transition-transform duration-200 ${isTemplateSortDesc ? 'rotate-180' : ''}`} />
                          </button>
                        </div>
                      </div>
                      <div className="p-2.5 border-b border-slate-100 bg-white sticky top-[53px] z-10 shrink-0">
                        <div className="relative">
                          <input
                            type="text"
                            placeholder="Tìm kiếm mẫu, nhóm, lịch trình..."
                            value={templateSearchQuery}
                            onChange={(e) => setTemplateSearchQuery(e.target.value)}
                            className="w-full pl-8 pr-8 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50/50"
                          />
                          <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                          {templateSearchQuery && (
                            <button
                              onClick={() => setTemplateSearchQuery('')}
                              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                              title="Xóa tìm kiếm"
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex-1 overflow-y-auto p-2 space-y-1">
                        {templates.filter(t => t.deptId === currentDept.id).length === 0 ? (
                          <div className="p-10 text-center text-slate-400 text-[10px] font-black uppercase tracking-widest italic flex flex-col items-center gap-3">
                            <FolderOpen size={32} className="opacity-20" />
                            Chưa có mẫu nào được lưu.
                          </div>
                        ) : (
                          (() => {
                            const currentDeptTemplates = templates.filter(t => {
                              if (!t || t.deptId !== currentDept.id) return false;
                              if (t.isFolder) return false;
                              if (!templateSearchQuery.trim()) return true;
                              const q = templateSearchQuery.toLowerCase().trim();
                              const matchesProcedures = (t.procedures || []).some(tp => {
                                const proc = procedures.find(p => p.id === tp.procedureId);
                                return (proc?.name || '').toLowerCase().includes(q);
                              });
                              const tmplName = (t.name || '').toLowerCase();
                              const tmplGroup = (t.group || '').toLowerCase();
                              return tmplName.includes(q) || tmplGroup.includes(q) || matchesProcedures;
                            });

                            if (currentDeptTemplates.length === 0) {
                              return (
                                <div className="p-10 text-center text-slate-400 text-[10px] font-black uppercase tracking-widest italic flex flex-col items-center gap-3">
                                  <FolderOpen size={32} className="opacity-20" />
                                  Không tìm thấy mẫu phù hợp.
                                </div>
                              );
                            }
                            
                            const buildTree = (tmpls: AppointmentTemplate[]) => {
                              const root: any = { isGroup: true, path: '', items: [] };
                              tmpls.forEach(t => {
                                const groupPath = t.group || 'Khác';
                                const parts = groupPath.split('/').filter(Boolean);
                                let current = root;
                                let currentPath = '';
                                
                                parts.forEach((part, idx) => {
                                  currentPath = currentPath ? `${currentPath}/${part}` : part;
                                  let group = current.items.find((i: any) => i.isGroup && i.path === currentPath);
                                  if (!group) {
                                    group = { isGroup: true, path: currentPath, name: part, items: [] };
                                    current.items.push(group);
                                  }
                                  current = group;
                                });
                                
                                current.items.push({ isGroup: false, template: t });
                              });
                              return root.items;
                            };

                            const treeData = buildTree(currentDeptTemplates);
                            const sortItems = (items: any[]) => {
                                items.sort((a, b) => {
                                  if (a.isGroup && !b.isGroup) return -1;
                                  if (!a.isGroup && b.isGroup) return 1;
                                  const nameA = (a.isGroup ? a.name : a.template?.name) || '';
                                  const nameB = (b.isGroup ? b.name : b.template?.name) || '';
                                  if (nameA === 'Khác') return 1;
                                  if (nameB === 'Khác') return -1;
                                  const cmp = nameA.localeCompare(nameB, 'vi');
                                  return isTemplateSortDesc ? -cmp : cmp;
                                });
                                items.forEach(i => { if (i.isGroup && Array.isArray(i.items)) sortItems(i.items); });
                            };
                            sortItems(treeData);

                            return treeData.map((item: any) => {
                              if (item.isGroup) {
                                return renderTemplateItems(item.path, item.items, 0);
                              }
                              return null;
                            });
                          })()
                        )}
                      </div>
                    </div>

                    {/* Template Preview */}
                    <div className="w-full md:w-2/3 flex flex-col bg-white">
                      <div className="p-4 border-b border-slate-100 font-medium text-slate-700 flex justify-between items-center bg-slate-50/10">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm font-bold text-slate-700 uppercase tracking-tight">Chi tiết mẫu</span>
                          {selectedTemplateId && (
                            <span className="text-[10px] text-slate-400 font-medium italic">Thay đổi công đoạn trong mẫu tại đây</span>
                          )}
                        </div>
                        {selectedTemplateId && (
                           <div className="flex items-center gap-3">
                             <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-sm">
                               <button 
                                 onClick={() => {
                                   const patAppts = appointments.filter(a => a.patientId === selectedPatientId && a.date === currentDate && a.deptId === currentDept.id);
                                   if (patAppts.length > 0) handleSyncFromTemplate(selectedTemplateId, patAppts);
                                   else handleApplyTemplate(selectedTemplateId);
                                 }}
                                 className="px-2 py-1 hover:bg-blue-50 text-blue-600 rounded flex items-center gap-1.5 transition-colors"
                                 title="Cập nhật BN hiện tại từ mẫu này"
                               >
                                 <RefreshCw size={14} />
                                 <span className="text-[9px] font-black uppercase">Cập nhật BN</span>
                               </button>
                               <div className="w-px h-3 bg-slate-200 mx-0.5" />
                               <button 
                                 onClick={() => {
                                   const patAppts = appointments.filter(a => a.patientId === selectedPatientId && a.date === currentDate && a.deptId === currentDept.id);
                                   if (patAppts.length > 0) handleSyncToTemplate(selectedTemplateId, patAppts);
                                   else alert("Chưa có chỉ định nào để cập nhật.");
                                 }}
                                 className="px-2 py-1 hover:bg-amber-50 text-amber-600 rounded flex items-center gap-1.5 transition-colors disabled:opacity-50"
                                 disabled={!appointments.some(a => a.patientId === selectedPatientId && a.date === currentDate && a.deptId === currentDept.id)}
                                 title="Cập nhật mẫu từ BN"
                               >
                                 <Save size={14} />
                                 <span className="text-[9px] font-black uppercase">Cập nhật mẫu</span>
                               </button>
                             </div>

                             <div className="h-6 w-px bg-slate-200 mx-1" />

                             <div className="flex items-center gap-2">
                               <input 
                                 type="checkbox" 
                                 id="includeStaff" 
                                 checked={includeStaffInTemplate} 
                                 onChange={(e) => setIncludeStaffInTemplate(e.target.checked)}
                                 className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                               />
                               <label htmlFor="includeStaff" className="text-[11px] font-black text-slate-500 cursor-pointer select-none uppercase tracking-tighter">Nhân sự</label>
                             </div>
                           </div>
                        )}
                      </div>
                      <div className="flex-1 overflow-y-auto p-4">
                        {!editingTemplate ? (
                          <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                            Chọn một mẫu bên trái để xem chi tiết
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div>
                              <label className="block text-sm font-medium text-slate-700 mb-1">Tên mẫu</label>
                              <input
                                type="text"
                                value={editingTemplate.name}
                                onChange={(e) => setEditingTemplate({...editingTemplate, name: e.target.value})}
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none font-medium"
                              />
                            </div>
                            
                            <div className="flex items-center justify-between pt-1">
                              <label className="block text-xs font-bold text-slate-700">Danh sách lịch trình ({editingTemplate.procedures?.length || 0})</label>
                              <Button 
                                size="sm" 
                                variant="secondary"
                                onClick={() => { setEditingTplProcIndex(null); setIsTplProcModalOpen(true); }}
                                className="bg-blue-50 text-blue-600 hover:bg-blue-100 border-none py-1 px-2.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Plus size={13} /> Thêm thủ thuật vào mẫu
                              </Button>
                            </div>

                            <div className="space-y-3">
                              {(editingTemplate.procedures || []).map((tProc, idx) => {
                                const proc = procedures.find(p => p.id === tProc.procedureId);
                                return (
                                  <div key={idx} className="p-3 border border-slate-200 rounded-xl bg-slate-50 space-y-3">
                                    <div className="flex justify-between items-center">
                                      <div className="font-medium text-slate-800 flex items-center gap-2">
                                        <div className="w-5 h-5 rounded bg-slate-100 flex items-center justify-center text-[10px] font-black text-slate-500">{getAbbreviation(proc?.name || '??')}</div>
                                        {proc?.name || 'Lịch trình đã xóa'}
                                      </div>
                                      <button 
                                        onClick={() => {
                                          const newProcs = [...editingTemplate.procedures];
                                          newProcs.splice(idx, 1);
                                          setEditingTemplate({...editingTemplate, procedures: newProcs});
                                        }}
                                        className="text-slate-400 hover:text-rose-500 transition-colors"
                                        title="Xóa lịch trình khỏi mẫu"
                                      >
                                        <Trash2 size={16} />
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                      <div>
                                        <label className="block text-xs font-medium text-slate-500 mb-1">Thời gian (HH:mm)</label>
                                        <div className="flex items-center gap-2">
                                          <input 
                                            type="text" 
                                            placeholder="HH:mm"
                                            maxLength={5}
                                            value={tProc.startTime}
                                            onChange={(e) => {
                                              let val = e.target.value.replace(/[^0-9:]/g, '');
                                              if (val.length === 2 && !val.includes(':') && e.target.selectionStart === 2) val += ':';
                                              const newProcs = [...editingTemplate.procedures];
                                              newProcs[idx] = {...tProc, startTime: val};
                                              setEditingTemplate({...editingTemplate, procedures: newProcs});
                                            }}
                                            onBlur={(e) => {
                                              const val = e.target.value;
                                              if (val && !val.match(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)) {
                                                // If invalid, we could reset or just let it be, but HH:mm is preferred
                                              }
                                            }}
                                            className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                                          />
                                          <span className="text-slate-400">-</span>
                                          <input 
                                            type="text" 
                                            placeholder="HH:mm"
                                            maxLength={5}
                                            value={tProc.endTime}
                                            onChange={(e) => {
                                              let val = e.target.value.replace(/[^0-9:]/g, '');
                                              if (val.length === 2 && !val.includes(':') && e.target.selectionStart === 2) val += ':';
                                              const newProcs = [...editingTemplate.procedures];
                                              newProcs[idx] = {...tProc, endTime: val};
                                              setEditingTemplate({...editingTemplate, procedures: newProcs});
                                            }}
                                            className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                                          />
                                        </div>
                                      </div>
                                      <div>
                                        <label className="block text-xs font-medium text-slate-500 mb-1">Nhân sự chính</label>
                                        <select
                                          value={tProc.staffId || ''}
                                          onChange={(e) => {
                                            const newProcs = [...editingTemplate.procedures];
                                            newProcs[idx] = {...tProc, staffId: e.target.value};
                                            setEditingTemplate({...editingTemplate, procedures: newProcs});
                                          }}
                                          className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                        >
                                          <option value="">-- Chọn nhân sự --</option>
                                          {(() => {
                                            const filtered = staff.filter(s => s.deptId === currentDept.id && (s.mainCapabilityIds?.includes(tProc.procedureId)));
                                            const list = filtered;
                                            return list.map(s => (
                                              <option key={s.id} value={s.id}>{s.name}</option>
                                            ));
                                          })()}
                                        </select>
                                      </div>
                                      {((proc?.asst1BusyEnd && proc.asst1BusyEnd > 0) || (proc?.assistant1BusyMinutes && proc.assistant1BusyMinutes > 0)) && (
                                        <div>
                                          <div className="flex items-center justify-between mb-1">
                                            <label className="block text-xs font-medium text-slate-500">Người phụ 1</label>
                                            <label 
                                              className="flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100/80 px-1.5 py-0.5 rounded border border-amber-200/70 cursor-pointer select-none"
                                              title="Người phụ 1 kiêm nhiệm luôn người phụ 2"
                                            >
                                              <input
                                                type="checkbox"
                                                checked={!!tProc.allowSameAssistant}
                                                onChange={(e) => {
                                                  const checked = e.target.checked;
                                                  const newProcs = [...editingTemplate.procedures];
                                                  newProcs[idx] = {
                                                    ...tProc,
                                                    allowSameAssistant: checked,
                                                    assistant2Id: checked && tProc.assistant1Id ? tProc.assistant1Id : (checked ? null : tProc.assistant2Id)
                                                  };
                                                  setEditingTemplate({...editingTemplate, procedures: newProcs});
                                                }}
                                                className="w-2.5 h-2.5 rounded text-amber-600 focus:ring-amber-500 border-amber-300 cursor-pointer"
                                              />
                                              <Link2 size={10} className={tProc.allowSameAssistant ? "text-amber-600" : "text-slate-400"} />
                                              <span>Kiêm Phụ 2</span>
                                            </label>
                                          </div>
                                          <select
                                            value={tProc.assistant1Id || ''}
                                            onChange={(e) => {
                                              const newProcs = [...editingTemplate.procedures];
                                              const val = e.target.value || null;
                                              newProcs[idx] = {
                                                ...tProc,
                                                assistant1Id: val,
                                                ...(tProc.allowSameAssistant ? { assistant2Id: val } : {})
                                              };
                                              setEditingTemplate({...editingTemplate, procedures: newProcs});
                                            }}
                                            className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                          >
                                            <option value="">-- Chọn người phụ --</option>
                                            {(() => {
                                              const filtered = staff.filter(s => s.deptId === currentDept.id && s.assistantCapabilityIds?.includes(tProc.procedureId) && s.id !== tProc.staffId);
                                              const list = filtered;
                                              return list.map(s => (
                                                <option key={s.id} value={s.id}>{s.name}</option>
                                              ));
                                            })()}
                                          </select>
                                        </div>
                                      )}
                                      {((proc?.asst2BusyEnd && proc.asst2BusyEnd > 0) || (proc?.assistant2BusyMinutes && proc.assistant2BusyMinutes > 0) || tProc.allowSameAssistant) && (
                                        <div>
                                          <div className="flex items-center justify-between mb-1">
                                            <label className="block text-xs font-medium text-slate-500">Người phụ 2</label>
                                            {tProc.allowSameAssistant && (
                                              <span className="text-[10px] text-amber-600 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                                (Kiêm nhiệm Phụ 1)
                                              </span>
                                            )}
                                          </div>
                                          <select
                                            value={tProc.allowSameAssistant ? (tProc.assistant1Id || '') : (tProc.assistant2Id || '')}
                                            disabled={!!tProc.allowSameAssistant}
                                            onChange={(e) => {
                                              const newProcs = [...editingTemplate.procedures];
                                              newProcs[idx] = { ...tProc, assistant2Id: e.target.value || null };
                                              setEditingTemplate({...editingTemplate, procedures: newProcs});
                                            }}
                                            className={`w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none ${tProc.allowSameAssistant ? 'bg-amber-50/50 text-amber-900 cursor-not-allowed' : ''}`}
                                          >
                                            <option value="">{tProc.allowSameAssistant ? '-- Tự động theo Phụ 1 --' : '-- Chọn người phụ 2 --'}</option>
                                            {(() => {
                                              const filtered = staff.filter(s => s.deptId === currentDept.id && s.assistantCapabilityIds?.includes(tProc.procedureId) && s.id !== tProc.staffId && (tProc.allowSameAssistant || s.id !== tProc.assistant1Id));
                                              return filtered.map(s => (
                                                <option key={s.id} value={s.id}>{s.name}</option>
                                              ));
                                            })()}
                                          </select>
                                        </div>
                                      )}
                                      {(proc?.requireMachine) && (
                                        <div>
                                          <label className="block text-xs font-medium text-slate-500 mb-1">Máy thực hiện</label>
                                          <select
                                            value={tProc.assignedMachineId || ''}
                                            onChange={(e) => {
                                              const newProcs = [...editingTemplate.procedures];
                                              newProcs[idx] = {...tProc, assignedMachineId: e.target.value || null};
                                              setEditingTemplate({...editingTemplate, procedures: newProcs});
                                            }}
                                            className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                          >
                                            <option value="">-- Chọn máy --</option>
                                            {(() => {
                                              const mProc = proc;
                                              const machines = mProc?.availableMachines || [];
                                              return machines.length > 0 ? (
                                                machines.map(mCode => (
                                                  <option key={mCode} value={mCode}>{mCode}</option>
                                                ))
                                              ) : (
                                                <option value="" disabled>Không có máy</option>
                                              );
                                            })()}
                                          </select>
                                        </div>
                                      )}
                                      {(((proc?.asst2BusyEnd && proc.asst2BusyEnd > 0) || (proc?.assistant2BusyMinutes && proc.assistant2BusyMinutes > 0)) || !!tProc.allowSameAssistant || !!tProc.assistant2Id) && (
                                        <div>
                                          <label className="block text-xs font-medium text-slate-500 mb-1">
                                            Người phụ 2 {tProc.allowSameAssistant && <span className="text-amber-600 font-semibold lowercase text-[10px]">(Đồng bộ Phụ 1)</span>}
                                          </label>
                                          <select
                                            disabled={!!tProc.allowSameAssistant}
                                            value={tProc.allowSameAssistant ? (tProc.assistant1Id || '') : (tProc.assistant2Id || '')}
                                            onChange={(e) => {
                                              const newProcs = [...editingTemplate.procedures];
                                              newProcs[idx] = {...tProc, assistant2Id: e.target.value || null};
                                              setEditingTemplate({...editingTemplate, procedures: newProcs});
                                            }}
                                            className={`w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none ${tProc.allowSameAssistant ? 'bg-amber-50/50 cursor-not-allowed border-amber-200 text-amber-900' : ''}`}
                                          >
                                            {tProc.allowSameAssistant ? (
                                              <option value="">-- Đồng bộ theo Phụ 1 --</option>
                                            ) : (
                                              <>
                                                <option value="">-- Chọn người phụ 2 --</option>
                                                {(() => {
                                                  const filtered = staff.filter(s => s.deptId === currentDept.id && (s.assistantCapabilityIds?.includes(tProc.procedureId) || s.capabilityIds?.includes(tProc.procedureId)) && s.id !== tProc.staffId && s.id !== tProc.assistant1Id);
                                                  const list = filtered.length > 0 ? filtered : staff.filter(s => s.deptId === currentDept.id && s.id !== tProc.staffId && s.id !== tProc.assistant1Id);
                                                  return list.map(s => (
                                                    <option key={s.id} value={s.id}>{s.name}</option>
                                                  ));
                                                })()}
                                              </>
                                            )}
                                          </select>
                                        </div>
                                      )}
                                      <div className="col-span-1">
                                        <label className="block text-xs font-medium text-slate-500 mb-1">Ghi chú</label>
                                        <input 
                                          type="text" 
                                          value={tProc.notes || ''}
                                          onChange={(e) => {
                                            const newProcs = [...editingTemplate.procedures];
                                            newProcs[idx] = {...tProc, notes: e.target.value};
                                            setEditingTemplate({...editingTemplate, procedures: newProcs});
                                          }}
                                          placeholder="Ghi chú..."
                                          className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="p-4 border-t border-slate-100 flex items-center justify-end gap-3 bg-slate-50">
                        {editingTemplate && JSON.stringify(editingTemplate) !== JSON.stringify(templates.find(t => t.id === selectedTemplateId)) && (
                          <Button variant="secondary" onClick={handleSaveEditedTemplate} className="bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-100 mr-auto">
                            <Save size={18} /> Lưu thay đổi
                          </Button>
                        )}
                        <Button variant="secondary" onClick={() => setIsLoadTemplateModalOpen(false)}>Đóng</Button>
                        <Button 
                          onClick={() => handleApplyTemplate()} 
                          disabled={isApplyingTemplate || !selectedTemplateId || !editingTemplate || (editingTemplate.procedures || []).length === 0} 
                          className="bg-blue-600 hover:bg-blue-700 text-white font-bold"
                        >
                          {isApplyingTemplate ? (
                            <>
                              <RefreshCw size={18} className="animate-spin" /> Đang áp dụng...
                            </>
                          ) : (
                            <>
                              <CheckCircle2 size={18} /> Áp dụng mẫu
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {isTplProcModalOpen && editingTemplate && (
              <TemplateProcModal
                isOpen={isTplProcModalOpen}
                onClose={() => { setIsTplProcModalOpen(false); setEditingTplProcIndex(null); }}
                onSave={handleSaveTplProc}
                staff={staff}
                procedures={procedures}
                currentDept={currentDept}
                initialData={editingTplProcIndex !== null ? editingTemplate.procedures?.[editingTplProcIndex] : undefined}
              />
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-300 p-8 text-center bg-slate-50/50">
             <div className="w-20 h-20 bg-white rounded-3xl flex items-center justify-center shadow-xl border border-slate-100 mb-6 rotate-3"><User size={40} className="text-slate-200" /></div>
             <p className="font-black text-xl text-slate-400 tracking-tight uppercase">Chọn bệnh nhân để lập lịch</p>
          </div>
        )}
      </div>
        </div>
      )}


      {activeTab === 'TEMPLATES' && (
        <TemplateManager
          templates={templates}
          procedures={procedures}
          staff={staff}
          currentDept={currentDept}
          onSaveTemplate={handleSaveTemplateData}
          onDeleteTemplate={handleDeleteTemplate}
          appointments={appointments}
          patients={patients}
          activeDate={currentDate}
          onApplyTemplateToPatient={handleApplyTemplateToPatient}
        />
      )}

      <BatchLoadModal 
        isOpen={isBatchLoadModalOpen}
        onClose={() => setIsBatchLoadModalOpen(false)}
        onConfirm={async (options) => {
          setIsProcessingBatch(true);
          setIsBatchLoadModalOpen(false);
          try {
            await onBatchLoadPreviousDay(options);
          } finally {
            setIsProcessingBatch(false);
          }
        }}
        currentDate={currentDate}
        patients={patients}
        staff={staff}
        procedures={procedures}
        attendanceRecords={attendanceRecords}
        machineShifts={machineShifts}
      />

      <QuickScheduleModal
        isOpen={isQuickScheduleModalOpen}
        onClose={() => setIsQuickScheduleModalOpen(false)}
        currentDate={currentDate}
        currentDept={currentDept}
        patients={patients}
        procedures={procedures}
        staff={staff}
        appointments={appointments}
        attendanceRecords={attendanceRecords}
      />

      {/* Modal Lịch sử biến động và hoàn tác chỉnh sửa */}
      <ScheduleHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
        currentDate={currentDate}
        currentDept={currentDept}
        deviations={deviations}
        isExplicitSnapshot={baselineInfo.isExplicitSnapshot}
        snapshotInfo={baselineInfo.snapshotInfo}
        onSaveSnapshot={onSaveScheduleSnapshot ? handleSaveSnapshot : undefined}
        isSavingSnapshot={isSavingVersion}
        onUndoChange={onUndoAppointmentChange}
      />

      {/* Modal Bảng Phân Bổ Thời Gian & Timeline Bận/Rảnh Nhân Sự */}
      <StaffTimelineModal
        isOpen={isStaffTimelineModalOpen}
        onClose={() => setIsStaffTimelineModalOpen(false)}
        currentDept={currentDept}
        activeDate={currentDate}
        staff={staff}
        appointments={appointments}
        procedures={procedures}
        attendanceRecords={attendanceRecords}
        patients={patients}
        doctorExamBlocks={doctorExamBlocks}
      />

      {/* Patient Note Modal */}
      {isNoteModalOpen && selectedPatient && (
        <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
                  <StickyNote size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-800 tracking-tight">
                    Ghi chú bệnh nhân
                  </h3>
                  <p className="text-xs font-bold text-slate-500">
                    Bệnh nhân: <span className="text-slate-800">{selectedPatient.name}</span> ({selectedPatient.gender} • {calculateAge(selectedPatient.dob)} tuổi)
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setIsNoteModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="py-5 space-y-3">
              <label className="text-[11px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                <FileText size={13} /> Nội dung ghi chú
              </label>
              <textarea
                autoFocus
                rows={4}
                value={noteInput}
                onChange={e => setNoteInput(e.target.value)}
                placeholder="Nhập ghi chú đặc biệt về bệnh nhân, lưu ý điều trị hoặc chỉ định..."
                className="w-full p-3.5 border-2 border-slate-200 rounded-2xl font-medium text-sm text-slate-800 focus:border-amber-400 focus:ring-4 focus:ring-amber-100 outline-none transition-all resize-none shadow-2xs"
              />
              <p className="text-[11px] text-slate-400 font-medium">
                Ghi chú này sẽ được lưu trực tiếp vào hồ sơ của bệnh nhân và hiển thị trên thanh tiêu đề lịch trình.
              </p>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 gap-3">
              {selectedPatient.note ? (
                <button
                  type="button"
                  disabled={isSavingNote}
                  onClick={handleDeleteNote}
                  className="px-4 py-2.5 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  <span>Xóa ghi chú</span>
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <Button 
                  type="button" 
                  variant="secondary" 
                  disabled={isSavingNote}
                  onClick={() => setIsNoteModalOpen(false)}
                  className="rounded-xl px-4 py-2.5 text-xs font-bold"
                >
                  HỦY
                </Button>
                <Button 
                  type="button"
                  disabled={isSavingNote}
                  onClick={handleSaveNote}
                  className="bg-amber-600 hover:bg-amber-700 text-white rounded-xl px-5 py-2.5 text-xs font-bold flex items-center gap-1.5 shadow-md shadow-amber-600/20 cursor-pointer"
                >
                  {isSavingNote ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>ĐANG LƯU...</span>
                    </>
                  ) : (
                    <>
                      <Save size={14} />
                      <span>LƯU GHI CHÚ</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Discharge Confirmation Modal */}
      {dischargingPatient && (
        <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center mb-2">
                <LogOut size={32} />
              </div>
              <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">
                {dischargingPatient.status === 'DISCHARGED' ? 'CẬP NHẬT GIỜ RA VIỆN' : 'XÁC NHẬN RA VIỆN'}
              </h3>
              <p className="text-sm text-slate-500 font-bold">Bệnh nhân: <span className="text-slate-800">{dischargingPatient.name}</span></p>
              
              <div className="w-full space-y-4 text-left">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                      <Calendar size={12} /> Ngày ra viện
                    </label>
                    <DateInput 
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-slate-800 focus:border-rose-400 outline-none transition-all"
                      value={dischargeDateInput.split('T')[0] || ''}
                      onChange={val => {
                        const time = dischargeDateInput.split('T')[1] || '00:00';
                        setDischargeDateInput(`${val}T${time}`);
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                      <Clock size={12} /> Giờ ra viện
                    </label>
                    <TimeInput 
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-slate-800 focus:border-rose-400 outline-none transition-all"
                      value={dischargeDateInput.split('T')[1] || ''}
                      onChange={val => {
                        const date = dischargeDateInput.split('T')[0] || new Date().toISOString().split('T')[0];
                        setDischargeDateInput(`${date}T${val}`);
                      }}
                    />
                  </div>
                </div>
              </div>

              {(() => {
                const syncedRv = getSyncedDischargeExam(dischargingPatient.id);
                if (syncedRv) {
                  return (
                    <button
                      type="button"
                      onClick={() => setDischargeDateInput(`${syncedRv.sourceDate}T${syncedRv.startTime}`)}
                      className="w-full px-3 py-2 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      title={`Áp dụng giờ khám ra viện (RV) từ HIS: ${syncedRv.sourceTime} — BS ${syncedRv.staffName}`}
                    >
                      <Stethoscope size={14} className="text-emerald-600 shrink-0" />
                      <span>Dùng giờ RV HIS: {formatDate(syncedRv.sourceDate)} {syncedRv.startTime}</span>
                    </button>
                  );
                }
                if (!isSupportDept && onOpenDoctorExamSync) {
                  return (
                    <div className="w-full px-3 py-2 rounded-2xl bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-medium leading-snug text-left">
                      Chưa có giờ RV từ HIS. Bạn có thể tích ra viện trước rồi bấm <strong>Lưu & Đồng bộ RV</strong> để lấy đúng giờ khám kết thúc.
                    </div>
                  );
                }
                return null;
              })()}

              <div className="flex flex-col gap-2 w-full pt-2">
                <div className="flex gap-3 w-full">
                  <Button onClick={() => setDischargingPatient(null)} variant="secondary" className="flex-1">HỦY</Button>
                  <Button onClick={() => handleConfirmDischarge(false)} className="flex-1 bg-rose-600 hover:bg-rose-700">
                    {dischargingPatient.status === 'DISCHARGED' ? 'CẬP NHẬT' : 'RA VIỆN'}
                  </Button>
                </div>
                {!isSupportDept && onOpenDoctorExamSync && (
                  <button
                    type="button"
                    onClick={() => handleConfirmDischarge(true)}
                    className="w-full py-2.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black uppercase tracking-wide flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98]"
                  >
                    <RefreshCw size={13} />
                    <span>{dischargingPatient.status === 'DISCHARGED' ? 'Cập nhật & Đồng bộ RV' : 'Lưu & Đồng bộ RV'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {isProcessingBatch && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[200] flex items-center justify-center p-6 text-center">
          <div className="bg-white p-10 rounded-[32px] shadow-2xl space-y-6 max-w-sm w-full animate-in zoom-in-95 duration-200">
            <div className="relative w-20 h-20 mx-auto">
              <div className="absolute inset-0 rounded-full border-4 border-slate-100"></div>
              <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin"></div>
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Đang xử lý dữ liệu</h3>
              <p className="text-sm font-bold text-slate-400 uppercase tracking-widest mt-2 animate-pulse">Vui lòng đợi trong giây lát...</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl">
              <p className="text-[11px] font-bold text-slate-500 uppercase leading-relaxed tracking-tight">
                Hệ thống đang tự động phân lịch, khớp nhân sự và tính toán máy thực hiện cho toàn bộ khoa.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
