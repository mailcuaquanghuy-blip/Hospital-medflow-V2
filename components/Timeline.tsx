
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { Staff, Appointment, AppointmentStatus, Procedure, Patient, TimelineViewMode, Department, DepartmentType, UserAccount, UserRole, ScheduleSnapshot, AttendanceRecord, ConflictDetail } from '../types';
import { BUSINESS_HOURS, DEPARTMENTS } from '../constants';
import { timeStringToMinutes, minutesToPixels, calculateAge, isInsideOfficeHours, getRoleLabel, minutesToTimeString, checkConflict, getLocalDateString, getPatientDischargeTag } from '../utils/timeUtils';
import { Zap, User, UserCog, Monitor, Filter, FilterX, Calendar, Bed, Clock, Search, Check, ChevronDown, ChevronUp, Printer, Building2, AlertTriangle, Info, Plus, RefreshCw, FileText, Link2, ArrowUpDown, History, CheckCircle2, BookmarkCheck, Loader2, X, Copy, Code2 } from 'lucide-react';
import { downloadCSV, copyTableToClipboard } from '../utils/csvUtils';
import { buildTimelineHisSyncPayload, buildTimelineDeviationsHisSyncPayload, TimelineDeviationsHisSyncPayload } from '../utils/hisSyncUtils';
import { getBaselineAppointments, getAllBaselineAppointments, setSessionBaseline, calculateDeviations, DeviationItem, formatDateVi } from '../utils/scheduleHistoryUtils';
import { ScheduleHistoryModal } from './ScheduleHistoryModal';
import { HisProcedureAuditModal } from './HisProcedureAuditModal';
import { DateInput } from './DateInput';

const TIMELINE_EXTENSION_SNIPPET = `// Thêm vào content script chạy trên trang MedFlow (manifest.json matches URL MedFlow)
window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data.type === 'MEDFLOW_SYNC_TIMELINE_PROCEDURES') {
    const payload = event.data;
    // payload.executionDate ("YYYY-MM-DD"), payload.executionDateDisplay ("DD/MM/YYYY")
    // payload.procedures[]: mỗi mục gồm procedureCategory ("Hành chính" | "Lâm sàng" | "Cận lâm sàng" | "Khác"),
    // isAdministrative, isClinical, executionDate, executionDateDisplay, startTime, endTime,
    // mainStaffName, assistant1Name, assistant2Name, machineCode, patientCode, patientName...
    window.postMessage({
      type: 'MEDFLOW_TIMELINE_HIS_SYNC_ACK',
      requestId: payload.requestId,
      message: \`Extension đã nhận \${payload.totalProcedures} thủ thuật ngày \${payload.executionDateDisplay}\`
    }, '*');

    chrome.runtime.sendMessage({ action: 'SYNC_TIMELINE_PROCEDURES_TO_HIS', payload }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        window.postMessage({
          type: 'MEDFLOW_TIMELINE_HIS_SYNC_ERROR',
          requestId: payload.requestId,
          error: res?.error || 'Không thể kết nối tab VNPT-HIS để đồng bộ.'
        }, '*');
        return;
      }
      window.postMessage({
        type: 'MEDFLOW_TIMELINE_HIS_SYNC_DONE',
        requestId: payload.requestId,
        syncedCount: res.syncedCount ?? payload.totalProcedures,
        message: res.message || \`Đã đồng bộ xong \${res.syncedCount ?? payload.totalProcedures} thủ thuật lên HIS.\`
      }, '*');
    });
  }
});`;

const DEVIATIONS_EXTENSION_SNIPPET = `// Thêm vào content script chạy trên trang MedFlow (manifest.json matches URL MedFlow)
window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data.type === 'MEDFLOW_SYNC_TIMELINE_DEVIATIONS') {
    const payload = event.data;
    // payload.executionDateDisplay ("DD/MM/YYYY"), payload.totalChanges
    // payload.changes[]: mỗi mục gồm changeType ("NEW" | "MODIFIED" | "DELETED"),
    // changedFields, changeDetails, procedureCategory ("Hành chính" | "Lâm sàng" | ...),
    // executionDate, executionDateDisplay, current (bản mới), previous (bản cũ)
    window.postMessage({
      type: 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_ACK',
      requestId: payload.requestId,
      message: \`Extension đã nhận \${payload.totalChanges} thay đổi ngày \${payload.executionDateDisplay}\`
    }, '*');

    chrome.runtime.sendMessage({ action: 'SYNC_TIMELINE_DEVIATIONS_TO_HIS', payload }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        window.postMessage({
          type: 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_ERROR',
          requestId: payload.requestId,
          error: res?.error || 'Không thể kết nối tab VNPT-HIS để đồng bộ thay đổi.'
        }, '*');
        return;
      }
      window.postMessage({
        type: 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_DONE',
        requestId: payload.requestId,
        syncedCount: res.syncedCount ?? payload.totalChanges,
        message: res.message || \`Đã đồng bộ xong \${res.syncedCount ?? payload.totalChanges} thay đổi lên HIS.\`
      }, '*');
    });
  }
});`;

const compareNamesByFirstName = (aName: string, bName: string) => {
  const partsA = aName.trim().split(/\s+/);
  const firstNameA = partsA.length > 0 ? partsA[partsA.length - 1] : aName;
  const partsB = bName.trim().split(/\s+/);
  const firstNameB = partsB.length > 0 ? partsB[partsB.length - 1] : bName;
  const cmp = firstNameA.localeCompare(firstNameB, 'vi');
  if (cmp !== 0) return cmp;
  return aName.localeCompare(bName, 'vi');
};

const getProcedureColor = (procedureId: string) => {
  const colors = [
    { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200 hover:bg-blue-100/50' },
    { text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100/50' },
    { text: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100/50' },
    { text: 'text-violet-700', bg: 'bg-violet-50 border-violet-200 hover:bg-violet-100/50' },
    { text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200 hover:bg-amber-100/50' },
    { text: 'text-cyan-700', bg: 'bg-cyan-50 border-cyan-200 hover:bg-cyan-100/50' },
    { text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200 hover:bg-rose-100/50' },
    { text: 'text-purple-700', bg: 'bg-purple-50 border-purple-200 hover:bg-purple-100/50' },
    { text: 'text-teal-700', bg: 'bg-teal-50 border-teal-200 hover:bg-teal-100/50' },
    { text: 'text-sky-700', bg: 'bg-sky-50 border-sky-200 hover:bg-sky-100/50' },
    { text: 'text-lime-700', bg: 'bg-lime-50 border-lime-200 hover:bg-lime-100/50' },
    { text: 'text-pink-700', bg: 'bg-pink-50 border-pink-200 hover:bg-pink-100/50' },
  ];
  
  if (!procedureId) return colors[0];
  let hash = 0;
  for (let i = 0; i < procedureId.length; i++) {
    hash = procedureId.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % colors.length;
  return colors[index];
};

interface HeaderMultiSelectProps {
  id?: string;
  placeholder: string;
  options: { id: string; label: string }[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  className?: string;
  showSearch?: boolean;
  openFilterId?: string | null;
  setOpenFilterId?: React.Dispatch<React.SetStateAction<string | null>>;
  align?: 'left' | 'right';
}

const HeaderMultiSelect: React.FC<HeaderMultiSelectProps> = ({ 
  id = '',
  placeholder, 
  options, 
  selectedIds, 
  onChange, 
  className = "",
  showSearch = false,
  openFilterId,
  setOpenFilterId,
  align = 'left'
}) => {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = (openFilterId !== undefined && setOpenFilterId) ? openFilterId === id : internalIsOpen;
  const [searchTerm, setSearchTerm] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        if (openFilterId !== undefined && setOpenFilterId) {
          setOpenFilterId(null);
        } else {
          setInternalIsOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, openFilterId, setOpenFilterId]);

  const toggleOption = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter(prev => prev !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const filteredOptions = options.filter(opt => 
    opt.label.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div 
      className={`relative w-full ${className}`} 
      ref={wrapperRef}
      onClick={(e) => e.stopPropagation()}
    >
       <div 
         className={`w-full px-2 py-1 bg-white text-slate-700 border border-slate-200 rounded text-[13px] font-bold cursor-pointer flex items-center justify-between shadow-sm transition-all h-8 ${isOpen ? 'ring-2 ring-primary/20 border-primary' : 'hover:border-primary/50'}`}
         onClick={() => {
           if (setOpenFilterId) {
             setOpenFilterId(prev => prev === id ? null : id);
           } else {
             setInternalIsOpen(prev => !prev);
           }
         }}
       >
          <div className="flex-1 truncate select-none text-left">
              <span className={`${selectedIds.length === 0 ? 'text-slate-500' : 'text-primary font-black'}`}>
                  {selectedIds.length === 0 
                     ? placeholder 
                     : `Đã chọn (${selectedIds.length})`}
              </span>
          </div>
          <ChevronDown size={14} className={`text-slate-400 ml-1 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
       </div>

       {isOpen && (
         <div className={`absolute top-full ${align === 'right' ? 'right-0' : 'left-0'} mt-1 min-w-[220px] w-full max-w-[290px] bg-white border border-slate-200 rounded-xl shadow-2xl z-[300] max-h-[280px] flex flex-col p-2 animate-in fade-in duration-75`}>
             {showSearch && (
               <div className="relative mb-1.5 shrink-0">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input 
                      className="w-full border border-slate-200 rounded-lg pl-7 pr-2 py-1 text-[13px] focus:ring-1 focus:ring-primary/20 outline-none font-sans"
                      placeholder="Tìm kiếm..."
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      autoFocus
                  />
               </div>
             )}
             <div className="flex-1 overflow-y-auto space-y-0.5 scrollbar-thin scrollbar-thumb-slate-200 max-h-[170px] pr-1">
                 {filteredOptions.length === 0 ? (
                     <div className="text-center text-[13px] text-slate-400 py-2">Không tìm thấy dữ liệu</div>
                 ) : (
                     filteredOptions.map(opt => (
                         <div 
                            key={opt.id} 
                            className={`flex items-center gap-2 p-1 py-1.5 rounded-lg cursor-pointer transition-colors ${selectedIds.includes(opt.id) ? 'bg-primary/5' : 'hover:bg-slate-50'}`}
                            onClick={() => toggleOption(opt.id)}
                         >
                            <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all shrink-0 ${selectedIds.includes(opt.id) ? 'bg-primary border-primary shadow-sm' : 'border-slate-300 bg-white'}`}>
                                {selectedIds.includes(opt.id) && <Check size={10} className="text-white" />}
                            </div>
                            <span className={`text-[13px] leading-tight select-none normal-case truncate ${selectedIds.includes(opt.id) ? 'text-slate-900 font-bold' : 'text-slate-600'}`} title={opt.label}>{opt.label}</span>
                         </div>
                     ))
                 )}
             </div>
             {selectedIds.length > 0 && (
                 <div className="pt-1.5 mt-1.5 border-t border-slate-100 flex justify-end shrink-0">
                     <button 
                        className="text-[11.5px] font-bold text-red-500 hover:text-red-600 hover:bg-red-50 px-2 py-0.5 rounded cursor-pointer"
                        onClick={() => onChange([])}
                     >
                         Xóa bộ lọc
                     </button>
                 </div>
             )}
         </div>
       )}
    </div>
  );
};

interface TimelineProps {
  date: string;
  onChangeDate?: (date: string) => void;
  staff: Staff[];
  appointments: Appointment[];
  allAppointments?: Appointment[];
  attendanceRecords?: AttendanceRecord[];
  procedures: Procedure[];
  patients: Patient[];
  viewMode: TimelineViewMode;
  filterText: string;
  currentDept?: Department;
  currentUser?: UserAccount;
  onAppointmentClick: (appt: Appointment) => void;
  onEmptySlotClick: (rowId: string, time: string, mode: TimelineViewMode) => void;
  onRecheckConflicts?: () => void;
  initialFilters?: {
    procedureIds?: string[];
    staffIds?: string[];
    deptIds?: string[];
  };
  scheduleSnapshots?: ScheduleSnapshot[];
  onSaveScheduleSnapshot?: (deptId: string, date: string) => void;
  onUndoAppointmentChange?: (apptId: string, type: 'NEW' | 'MODIFIED' | 'DELETED', originalAppt?: Appointment) => void;
  onOpenExtensionApi?: () => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  date,
  onChangeDate,
  staff,
  appointments,
  allAppointments,
  attendanceRecords = [],
  procedures,
  patients,
  viewMode,
  filterText,
  currentDept,
  currentUser,
  onAppointmentClick,
  onEmptySlotClick,
  onRecheckConflicts,
  initialFilters,
  scheduleSnapshots = [],
  onSaveScheduleSnapshot,
  onUndoAppointmentChange,
  onOpenExtensionApi,
}) => {
  const pixelsPerMinute = 1.8;
  const startHour = 0;       
  const endHour = 24;        
  const totalMinutes = (endHour - startHour) * 60;
  const timelineWidth = minutesToPixels(totalMinutes, pixelsPerMinute);

  const [openFilterId, setOpenFilterId] = useState<string | null>(null);

  const deptKey = currentDept?.id || 'default';

  const [sortBy, setSortBy] = useState<string>(() => {
    return sessionStorage.getItem(`medflow_tl_sortBy_${deptKey}`) || 'PATIENT_GROUP';
  });
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(() => {
    return (sessionStorage.getItem(`medflow_tl_sortDir_${deptKey}`) as 'asc' | 'desc') || 'asc';
  });

  const getSavedArray = (key: string, fallback: string[]) => {
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  };

  const [headerPatientStatusFilters, setHeaderPatientStatusFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_pStatus_${deptKey}`, [])
  );
  const [headerPatientFilters, setHeaderPatientFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_pFilter_${deptKey}`, [])
  );
  const [headerBedTypeFilters, setHeaderBedTypeFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_bedType_${deptKey}`, [])
  );
  const [headerDeptFilters, setHeaderDeptFilters] = useState<string[]>(() => {
    const defaultVal = (initialFilters?.deptIds && initialFilters.deptIds.length > 0)
      ? initialFilters.deptIds
      : [];
    const saved = getSavedArray(`medflow_tl_dept_${deptKey}`, defaultVal);
    // Sanitize saved against allowed departments for currentDept
    if (!currentDept) return saved;
    const isSupport = currentDept.type === DepartmentType.SUPPORT;
    const allowed = isSupport
      ? DEPARTMENTS.filter(d => d.type === DepartmentType.CLINICAL || d.id === currentDept.id).map(d => d.id)
      : DEPARTMENTS.filter(d => d.type === DepartmentType.SUPPORT || d.id === currentDept.id).map(d => d.id);
    return saved.filter(id => allowed.includes(id));
  });
  const [headerProcedureStatusFilters, setHeaderProcedureStatusFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_procStatus_${deptKey}`, [])
  );
  const [headerProcedureFilters, setHeaderProcedureFilters] = useState<string[]>(() => {
    const defaultVal = (initialFilters?.procedureIds && initialFilters.procedureIds.length > 0)
      ? initialFilters.procedureIds
      : [];
    return getSavedArray(`medflow_tl_proc_${deptKey}`, defaultVal);
  });
  const [headerStaffRoleFilters, setHeaderStaffRoleFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_staffRole_${deptKey}`, [])
  );
  const [headerStaffIdFilters, setHeaderStaffIdFilters] = useState<string[]>(() => {
    const defaultVal = (initialFilters?.staffIds && initialFilters.staffIds.length > 0)
      ? initialFilters.staffIds
      : [];
    return getSavedArray(`medflow_tl_staffId_${deptKey}`, defaultVal);
  });
  const [headerTimeShiftFilters, setHeaderTimeShiftFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_timeShift_${deptKey}`, [])
  );
  const [headerMachineFilters, setHeaderMachineFilters] = useState<string[]>(() =>
    getSavedArray(`medflow_tl_machine_${deptKey}`, [])
  );

  const [filterModifiedOnly, setFilterModifiedOnly] = useState<boolean>(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState<boolean>(false);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState<boolean>(false);
  const [copiedCsv, setCopiedCsv] = useState<boolean>(false);
  const [isHisAuditModalOpen, setIsHisAuditModalOpen] = useState<boolean>(false);
  const [hisTimelineSyncBanner, setHisTimelineSyncBanner] = useState<{
    status: 'sent' | 'ack' | 'progress' | 'done' | 'error';
    requestId: string;
    totalProcedures: number;
    executionDateDisplay: string;
    deptName: string;
    summaryByCategory: Record<string, number>;
    message?: string;
    percent?: number;
    timedOut?: boolean;
  } | null>(null);
  const [showHisExtensionGuide, setShowHisExtensionGuide] = useState<boolean>(false);
  const [copiedExtensionSnippet, setCopiedExtensionSnippet] = useState<boolean>(false);
  const [deviationsSyncModalPayload, setDeviationsSyncModalPayload] = useState<TimelineDeviationsHisSyncPayload | null>(null);
  const [deviationsSyncStatus, setDeviationsSyncStatus] = useState<{
    status: 'sent' | 'ack' | 'progress' | 'done' | 'error';
    requestId: string;
    message?: string;
    percent?: number;
    timedOut?: boolean;
  } | null>(null);
  const [showDeviationsSnippet, setShowDeviationsSnippet] = useState<boolean>(false);
  const [copiedDeviationsSnippet, setCopiedDeviationsSnippet] = useState<boolean>(false);

  const baselineInfo = useMemo(() => {
    if (!currentDept) return { baselineAppts: [], isExplicitSnapshot: false, snapshotInfo: undefined };
    return getBaselineAppointments(currentDept.id, date, appointments, scheduleSnapshots);
  }, [currentDept, date, appointments, scheduleSnapshots]);

  const deviations: DeviationItem[] = useMemo(() => {
    if (!currentDept) return [];
    const deptAppts = appointments.filter(a => a.deptId === currentDept.id && a.date === date);
    return calculateDeviations(deptAppts, baselineInfo.baselineAppts, patients, procedures, staff, currentDept.id, date, baselineInfo.isExplicitSnapshot);
  }, [appointments, baselineInfo, currentDept, date, patients, procedures, staff]);

  useEffect(() => {
    sessionStorage.setItem(`medflow_tl_sortBy_${deptKey}`, sortBy);
    sessionStorage.setItem(`medflow_tl_sortDir_${deptKey}`, sortDir);
    sessionStorage.setItem(`medflow_tl_pStatus_${deptKey}`, JSON.stringify(headerPatientStatusFilters));
    sessionStorage.setItem(`medflow_tl_pFilter_${deptKey}`, JSON.stringify(headerPatientFilters));
    sessionStorage.setItem(`medflow_tl_bedType_${deptKey}`, JSON.stringify(headerBedTypeFilters));
    sessionStorage.setItem(`medflow_tl_dept_${deptKey}`, JSON.stringify(headerDeptFilters));
    sessionStorage.setItem(`medflow_tl_procStatus_${deptKey}`, JSON.stringify(headerProcedureStatusFilters));
    sessionStorage.setItem(`medflow_tl_proc_${deptKey}`, JSON.stringify(headerProcedureFilters));
    sessionStorage.setItem(`medflow_tl_staffRole_${deptKey}`, JSON.stringify(headerStaffRoleFilters));
    sessionStorage.setItem(`medflow_tl_staffId_${deptKey}`, JSON.stringify(headerStaffIdFilters));
    sessionStorage.setItem(`medflow_tl_timeShift_${deptKey}`, JSON.stringify(headerTimeShiftFilters));
    sessionStorage.setItem(`medflow_tl_machine_${deptKey}`, JSON.stringify(headerMachineFilters));
  }, [
    deptKey, sortBy, sortDir, headerPatientStatusFilters, headerPatientFilters, headerBedTypeFilters,
    headerDeptFilters, headerProcedureStatusFilters, headerProcedureFilters, headerStaffRoleFilters,
    headerStaffIdFilters, headerTimeShiftFilters, headerMachineFilters
  ]);

  const activeFiltersCount = useMemo(() => {
    return (
      (filterModifiedOnly ? 1 : 0) +
      headerPatientStatusFilters.length +
      headerPatientFilters.length +
      headerBedTypeFilters.length +
      headerDeptFilters.length +
      headerProcedureStatusFilters.length +
      headerProcedureFilters.length +
      headerStaffRoleFilters.length +
      headerStaffIdFilters.length +
      headerTimeShiftFilters.length +
      headerMachineFilters.length
    );
  }, [
    filterModifiedOnly,
    headerPatientStatusFilters,
    headerPatientFilters,
    headerBedTypeFilters,
    headerDeptFilters,
    headerProcedureStatusFilters,
    headerProcedureFilters,
    headerStaffRoleFilters,
    headerStaffIdFilters,
    headerTimeShiftFilters,
    headerMachineFilters
  ]);

  const clearHeaderFiltersOnly = () => {
    setHeaderPatientStatusFilters([]);
    setHeaderPatientFilters([]);
    setHeaderBedTypeFilters([]);
    setHeaderDeptFilters([]);
    setHeaderProcedureStatusFilters([]);
    setHeaderProcedureFilters([]);
    setHeaderStaffRoleFilters([]);
    setHeaderStaffIdFilters([]);
    setHeaderTimeShiftFilters([]);
    setHeaderMachineFilters([]);
    setOpenFilterId(null);

    // Clear session storage for this department
    sessionStorage.removeItem(`medflow_tl_pStatus_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_pFilter_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_bedType_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_dept_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_procStatus_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_proc_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_staffRole_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_staffId_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_timeShift_${deptKey}`);
    sessionStorage.removeItem(`medflow_tl_machine_${deptKey}`);
  };

  const handleClearAllFilters = () => {
    clearHeaderFiltersOnly();
    setFilterModifiedOnly(false);
  };

  const handleToggleFilterModifiedOnly = () => {
    if (!filterModifiedOnly) {
      clearHeaderFiltersOnly();
      setFilterModifiedOnly(true);
    } else {
      setFilterModifiedOnly(false);
    }
  };

  // Derived helper lists to prevent virtual filtering data
  const dayAppointments = useMemo(() => {
    return appointments.filter(a => a.date === date);
  }, [appointments, date]);

  // Patients actually having appointments today in this department / related specialties
  const activePatients = useMemo(() => {
    const activePatientIds = new Set(dayAppointments.map(a => a.patientId));
    return patients
      .filter(p => {
        if (!activePatientIds.has(p.id)) return false;
        if (currentDept?.type === DepartmentType.CLINICAL) {
          return p.admittedByDeptId === currentDept.id;
        }
        return true;
      })
      .sort((a, b) => compareNamesByFirstName(a.name, b.name));
  }, [dayAppointments, patients, currentDept]);

  // Departments actually relevant today for currentDept
  const activeDepartments = useMemo(() => {
    if (!currentDept) return [];
    const relevantDeptIds = new Set<string>();
    relevantDeptIds.add(currentDept.id);

    dayAppointments.forEach(a => {
      const proc = procedures.find(p => p.id === a.procedureId);
      const procedureDeptId = proc?.deptId || a.deptId;
      const patient = patients.find(p => p.id === a.patientId);

      if (currentDept.type === DepartmentType.CLINICAL) {
        // Trong khoa lâm sàng: chỉ thêm chính khoa này và các chuyên khoa hỗ trợ (SUPPORT) có lịch trình cho bệnh nhân khoa này
        const pDept = DEPARTMENTS.find(d => d.id === procedureDeptId);
        if (procedureDeptId === currentDept.id || pDept?.type === DepartmentType.SUPPORT) {
          relevantDeptIds.add(procedureDeptId);
        }
      } else {
        // Trong khoa chuyên khoa (SUPPORT): thêm chính khoa này và các khoa lâm sàng gửi bệnh nhân đến
        if (patient?.admittedByDeptId) {
          relevantDeptIds.add(patient.admittedByDeptId);
        }
        if (procedureDeptId) {
          relevantDeptIds.add(procedureDeptId);
        }
      }
    });

    return DEPARTMENTS.filter(d => relevantDeptIds.has(d.id));
  }, [dayAppointments, procedures, patients, currentDept]);

  // Procedures actually performed today for currentDept and related specialties
  const activeProcedures = useMemo(() => {
    const todayProcIds = new Set(dayAppointments.map(a => a.procedureId));
    return procedures
      .filter(p => {
        if (!todayProcIds.has(p.id)) return false;
        if (currentDept?.type === DepartmentType.CLINICAL) {
          const procDept = DEPARTMENTS.find(d => d.id === p.deptId);
          // Chỉ hiển thị thủ thuật của chính khoa này hoặc của chuyên khoa hỗ trợ (SUPPORT)
          return !p.deptId || p.deptId === currentDept.id || procDept?.type === DepartmentType.SUPPORT;
        } else if (currentDept?.type === DepartmentType.SUPPORT) {
          return !p.deptId || p.deptId === currentDept.id;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [dayAppointments, procedures, currentDept]);

  // Staff actually working today
  const activeStaff = useMemo(() => {
    const todayStaffIds = new Set();
    dayAppointments.forEach(a => {
      if (a.staffId) todayStaffIds.add(a.staffId);
      if (a.assistant1Id) todayStaffIds.add(a.assistant1Id);
      if (a.assistant2Id) todayStaffIds.add(a.assistant2Id);
    });
    return staff
      .filter(s => todayStaffIds.has(s.id))
      .sort((a, b) => compareNamesByFirstName(a.name, b.name));
  }, [dayAppointments, staff]);

  // Machines actually active today
  const activeMachines = useMemo(() => {
    const todayMachineIds = new Set<string>();
    dayAppointments.forEach(a => {
      if (a.assignedMachineId) todayMachineIds.add(a.assignedMachineId);
    });
    return Array.from(todayMachineIds).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [dayAppointments]);

  const rows = useMemo(() => {
    switch (viewMode) {
      case 'PROCEDURE':
        return [...procedures]
          .filter(p => {
            if (!currentDept) return true;
            if (currentDept.type === DepartmentType.CLINICAL) {
              const procDept = DEPARTMENTS.find(d => d.id === p.deptId);
              return !p.deptId || p.deptId === currentDept.id || procDept?.type === DepartmentType.SUPPORT;
            } else if (currentDept.type === DepartmentType.SUPPORT) {
              return !p.deptId || p.deptId === currentDept.id;
            }
            return true;
          })
          .sort((a, b) => {
            const aIsCurrent = !currentDept || a.deptId === currentDept.id;
            const bIsCurrent = !currentDept || b.deptId === currentDept.id;
            if (aIsCurrent && !bIsCurrent) return -1;
            if (!aIsCurrent && bIsCurrent) return 1;
            return a.name.localeCompare(b.name);
          })
          .flatMap(p => {
             const procs = [
               {
                 id: `${p.id}_ALL`,
                 originalId: p.id,
                 role: 'ALL',
                 title: p.name,
                 subtitle: `Tổng (${p.durationMinutes}p)`,
                 color: 'bg-amber-500',
                 icon: <Zap size={14} />
               },
               {
                 id: `${p.id}_MAIN`,
                 originalId: p.id,
                 role: 'MAIN',
                 title: `↳ ${p.name}`,
                 subtitle: 'Chính',
                 color: 'bg-amber-100',
                 icon: <span className="opacity-0 w-3.5"></span>
               }
             ];
             if ((p.asst1BusyEnd ?? p.assistant1BusyMinutes ?? 0) > 0) {
               procs.push({
                 id: `${p.id}_ASST1`,
                 originalId: p.id,
                 role: 'ASST1',
                 title: `↳ ${p.name}`,
                 subtitle: 'Phụ 1',
                 color: 'bg-amber-50',
                 icon: <span className="opacity-0 w-3.5"></span>
               });
             }
             if ((p.asst2BusyEnd ?? p.assistant2BusyMinutes ?? 0) > 0) {
               procs.push({
                 id: `${p.id}_ASST2`,
                 originalId: p.id,
                 role: 'ASST2',
                 title: `↳ ${p.name}`,
                 subtitle: 'Phụ 2',
                 color: 'bg-amber-50',
                 icon: <span className="opacity-0 w-3.5"></span>
               });
             }
             return procs;
          });
      case 'PATIENT': 
        return patients.filter(p => {
          if (currentDept?.type === DepartmentType.CLINICAL && p.admittedByDeptId !== currentDept.id) return false;
          if (p.status !== 'TREATING' && p.status !== 'DISCHARGED') return false;
          const admissionDateStr = getLocalDateString(p.admissionDate);
          if (admissionDateStr && date < admissionDateStr) return false;
          const isDischarged = p.status === 'DISCHARGED';
          const dischargeDateStr = getLocalDateString(p.dischargeDate);
          if (isDischarged && dischargeDateStr && dischargeDateStr < date) return false;
          return true;
        }).map(p => {
          const dischargeTag = getPatientDischargeTag(p);
          return {
            id: p.id,
            originalId: p.id,
            role: 'ALL',
            title: p.name + (dischargeTag ? ` (${dischargeTag})` : ''),
            subtitle: `G: ${p.bedNumber} | ${p.bedType || 'Nội trú'} | ${calculateAge(p.dob)}t | BH: ${p.insuranceLevel || '100%'}${p.note ? ` | ${p.note}` : ''}`,
            color: p.status === 'DISCHARGED' ? 'bg-slate-400' : 'bg-emerald-500',
            icon: <User size={14} />
          };
        });
      case 'STAFF':
        return staff.filter(s => !currentDept || s.deptId === currentDept.id).map(s => ({
          id: s.id,
          originalId: s.id,
          role: 'ALL',
          title: s.name,
          subtitle: s.role === 'Doctor' ? 'Bác sĩ' : 
                    s.role === 'Technician' ? 'KTV' : 
                    s.role === 'Nurse' ? 'Điều dưỡng' : 
                    s.role === 'PhysicianAssistant' ? 'Y sĩ' : 
                    s.role === 'Pharmacist' ? 'Dược sĩ' : s.role,
          color: s.role === 'Doctor' ? 'bg-indigo-500' : 
                 s.role === 'Pharmacist' ? 'bg-emerald-500' : 
                 s.role === 'PhysicianAssistant' ? 'bg-purple-500' : 'bg-sky-500',
          icon: <UserCog size={14} />
        }));
      default:
        return [];
    }
  }, [viewMode, staff, procedures, patients]);

  const targetAppointmentsPool = allAppointments || appointments;

  const dayAppts = useMemo(() => {
    return targetAppointmentsPool.filter(a => a.date === date);
  }, [targetAppointmentsPool, date]);

  const allDynamicConflicts = useMemo(() => {
    const conflicts = new Map<string, ConflictDetail[]>();
    dayAppts.forEach(a => {
      const res = checkConflict(
        a.startTime,
        a.endTime,
        a.date,
        a.staffId,
        a.patientId,
        dayAppts,
        staff,
        procedures,
        attendanceRecords,
        patients,
        a.procedureId,
        a.id,
        a.assistant1Id,
        a.assistant2Id,
        a
      );
      if (res.conflictDetails.length > 0) {
        conflicts.set(a.id, res.conflictDetails);
      }
    });
    return conflicts;
  }, [dayAppts, staff, procedures, attendanceRecords, patients]);

  const filteredAppointments = useMemo(() => {
    // Only process appointments for the current active date that belong to currentDept or related specialties
    let result = dayAppointments;
    
    // Quick pre-indexing for O(1) lookup
    const patMap = new Map<string, Patient>();
    patients.forEach(p => patMap.set(p.id, p));
    const staffMap = new Map<string, Staff>();
    staff.forEach(s => staffMap.set(s.id, s));
    const procMap = new Map<string, Procedure>();
    procedures.forEach(pr => procMap.set(pr.id, pr));

    // Đảm bảo chỉ xử lý đúng các lịch trình thuộc khoa hiện tại hoặc chuyên khoa liên quan
    if (currentDept) {
      const isSupport = currentDept.type === DepartmentType.SUPPORT;
      result = result.filter(a => {
        const proc = procMap.get(a.procedureId);
        const procedureDeptId = proc?.deptId || a.deptId;
        const patient = patMap.get(a.patientId);
        const performingDept = DEPARTMENTS.find(d => d.id === procedureDeptId);

        if (isSupport) {
          // Khoa cận lâm sàng / chuyên khoa: chỉ nhận các lịch trình do chính khoa thực hiện
          return procedureDeptId === currentDept.id || a.deptId === currentDept.id;
        } else {
          // Khoa lâm sàng:
          // 1. Do chính khoa thực hiện
          if (a.deptId === currentDept.id || procedureDeptId === currentDept.id) return true;
          // 2. Chuyên khoa hỗ trợ (SUPPORT) thực hiện cho bệnh nhân của khoa này
          if (patient && patient.admittedByDeptId === currentDept.id) {
            return performingDept?.type === DepartmentType.SUPPORT || !performingDept;
          }
          return false;
        }
      });
    }

    // Lọc các lịch trình có biến động so với bản chốt
    if (filterModifiedOnly) {
      const dayDeviations = deviations.filter(d => d.date === date);
      const changedIds = new Set(dayDeviations.map(d => d.id));
      const activeChanged = result.filter(a => changedIds.has(a.id));

      // Bổ sung các lịch trình đã xóa trong ngày làm việc để hiển thị dạng bóng mờ
      const deletedDevs = dayDeviations.filter(d => d.type === 'DELETED');
      const deletedAppts: Appointment[] = [];
      deletedDevs.forEach(d => {
        const apptObj: Appointment = d.originalAppt || {
          id: d.id,
          patientId: d.patientId,
          staffId: '',
          procedureId: '',
          deptId: currentDept?.id || '',
          date: d.date || date,
          startTime: '08:00',
          endTime: '08:30',
          status: AppointmentStatus.PENDING,
          notes: 'Xóa lịch trình'
        };
        deletedAppts.push({
          ...apptObj,
          isDeleted: true
        });
      });

      result = [...activeChanged, ...deletedAppts];
    }
    
    if (filterText) {
      const lower = filterText.toLowerCase();
      result = result.filter(a => {
        const p = patMap.get(a.patientId);
        const s = staffMap.get(a.staffId);
        const pr = procMap.get(a.procedureId);
        return (
          (p?.name?.toLowerCase().includes(lower)) ||
          (p?.code?.toLowerCase().includes(lower)) ||
          (s?.name?.toLowerCase().includes(lower)) ||
          (pr?.name?.toLowerCase().includes(lower))
        );
      });
    }

    if (viewMode === 'GENERAL') {
        // Patient status filter (headerPatientStatusFilters)
        if (headerPatientStatusFilters.length > 0) {
            result = result.filter(a => {
                const p = patMap.get(a.patientId);
                if (!p) return false;
                const isDischarged = p.status === 'DISCHARGED';
                const dischargeDateStr = getLocalDateString(p.dischargeDate);
                const isDischargedOnDate = isDischarged && dischargeDateStr === date;
                const isTreatingOnDate = !isDischarged || (dischargeDateStr ? dischargeDateStr > date : false);

                return headerPatientStatusFilters.some(filter => {
                    if (filter === 'TREATING') {
                        return isTreatingOnDate;
                    }
                    if (filter === 'DISCHARGED') {
                        return isDischargedOnDate;
                    }
                    return false;
                });
            });
        }

        // Patient ID filter (headerPatientFilters)
        if (headerPatientFilters.length > 0) {
            result = result.filter(a => {
                return headerPatientFilters.includes(a.patientId);
            });
        }

        // Bed type filter (headerBedTypeFilters)
        if (headerBedTypeFilters.length > 0) {
            result = result.filter(a => {
                const p = patMap.get(a.patientId);
                const bedType = p?.bedType || 'Nội trú';
                return headerBedTypeFilters.some(filter => {
                    if (filter === 'Nội trú') return bedType === 'Nội trú';
                    if (filter === 'Nội trú ban ngày') return bedType === 'Nội trú ban ngày';
                    if (filter === 'Khác') return bedType !== 'Nội trú' && bedType !== 'Nội trú ban ngày';
                    return false;
                });
            });
        }

        // Department filter (headerDeptFilters)
        if (headerDeptFilters.length > 0) {
            result = result.filter(a => {
                const proc = procMap.get(a.procedureId);
                const procedureDeptId = proc?.deptId || a.deptId;
                const patient = patMap.get(a.patientId);

                if (currentDept?.type === DepartmentType.SUPPORT) {
                    // Trong khoa chuyên khoa (SUPPORT):
                    // Khớp procedureDeptId hoặc khoa lâm sàng gửi đến (patient.admittedByDeptId)
                    return headerDeptFilters.some(filterId => 
                        filterId === procedureDeptId || 
                        filterId === a.deptId || 
                        patient?.admittedByDeptId === filterId
                    );
                } else {
                    // Trong khoa lâm sàng:
                    return headerDeptFilters.includes(procedureDeptId);
                }
            });
        }

        // Procedure status filter (headerProcedureStatusFilters)
        if (headerProcedureStatusFilters.length > 0) {
            result = result.filter(a => {
                const dynamicConflicts = allDynamicConflicts.get(a.id) || [];
                const hasDynamicConflict = dynamicConflicts.some(c => c.level === 1);
                return headerProcedureStatusFilters.some(filter => {
                    if (filter === 'ERROR') {
                        return hasDynamicConflict;
                    }
                    if (filter === 'NO_ERROR') {
                        return !hasDynamicConflict;
                    }
                    return false;
                });
            });
        }

        // Procedure ID filter (headerProcedureFilters)
        if (headerProcedureFilters.length > 0) {
            result = result.filter(a => {
                return headerProcedureFilters.includes(a.procedureId);
            });
        }

        // Staff filter (headerStaffIdFilters & headerStaffRoleFilters)
        if (headerStaffIdFilters.length > 0 || headerStaffRoleFilters.length > 0) {
            result = result.filter(a => {
                if (headerStaffIdFilters.length > 0) {
                    const rolesToCheck = headerStaffRoleFilters.length > 0 ? headerStaffRoleFilters : ['MAIN', 'ASST1', 'ASST2'];
                    return headerStaffIdFilters.some(staffId => {
                        const isMain = rolesToCheck.includes('MAIN') && a.staffId === staffId;
                        const isAsst1 = rolesToCheck.includes('ASST1') && a.assistant1Id === staffId;
                        const isAsst2 = rolesToCheck.includes('ASST2') && a.assistant2Id === staffId;
                        return isMain || isAsst1 || isAsst2;
                    });
                } else {
                    return headerStaffRoleFilters.some(role => {
                        if (role === 'MAIN') return !!a.staffId;
                        if (role === 'ASST1') return !!a.assistant1Id;
                        if (role === 'ASST2') return !!a.assistant2Id;
                        return false;
                    });
                }
            });
        }

        // Time shift filter (headerTimeShiftFilters)
        if (headerTimeShiftFilters.length > 0) {
            result = result.filter(a => {
                const parts = a.startTime.split(':');
                const startHour = parseInt(parts[0], 10) || 0;
                return headerTimeShiftFilters.some(filter => {
                    if (filter === 'MORNING') return startHour < 12;
                    if (filter === 'AFTERNOON') return startHour >= 12;
                    return false;
                });
            });
        }

        // Machine filter (headerMachineFilters)
        if (headerMachineFilters.length > 0) {
            result = result.filter(a => {
                return headerMachineFilters.some(filter => {
                    if (filter === 'NoMachine') return !a.assignedMachineId;
                    return a.assignedMachineId === filter;
                });
            });
        }
    }

    const withTimes = result.map(appt => ({
        appt,
        start: timeStringToMinutes(appt.startTime),
        end: timeStringToMinutes(appt.endTime)
    }));
    const enriched = withTimes.map(({ appt, start, end }) => {
        const overlaps = withTimes.filter(other => {
            if (appt.id === other.appt.id) return false;
            return Math.max(start, other.start) < Math.min(end, other.end);
        }).length;
        return { ...appt, overlapLevel: overlaps };
    });

    if (viewMode === 'GENERAL') {
        return [...enriched].sort((a, b) => {
            const aIsCurrent = !currentDept || a.deptId === currentDept.id;
            const bIsCurrent = !currentDept || b.deptId === currentDept.id;
            
            if (aIsCurrent && !bIsCurrent) return -1;
            if (!aIsCurrent && bIsCurrent) return 1;
            
            const isAsc = sortDir === 'asc';
            
            if (sortBy === 'PATIENT_GROUP') {
                const patA = patMap.get(a.patientId);
                const patB = patMap.get(b.patientId);
                const pNameA = patA?.name || '';
                const pNameB = patB?.name || '';
                
                const nameCompare = compareNamesByFirstName(pNameA, pNameB);
                if (nameCompare !== 0) return isAsc ? nameCompare : -nameCompare;
                
                if (a.patientId !== b.patientId) {
                    return isAsc 
                        ? a.patientId.localeCompare(b.patientId) 
                        : b.patientId.localeCompare(a.patientId);
                }
                
                const diffTime = timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime);
                return isAsc ? diffTime : -diffTime;
            }
            
            if (sortBy === 'PATIENT_NAME') {
                const patA = patMap.get(a.patientId);
                const patB = patMap.get(b.patientId);
                const valA = patA?.name || '';
                const valB = patB?.name || '';
                const comp = compareNamesByFirstName(valA, valB);
                return isAsc ? comp : -comp;
            }
            
            if (sortBy === 'BED') {
                const patA = patMap.get(a.patientId);
                const patB = patMap.get(b.patientId);
                const bedA = patA?.bedNumber || '';
                const bedB = patB?.bedNumber || '';
                const numA = parseInt(bedA.replace(/\D/g, ''), 10) || 0;
                const numB = parseInt(bedB.replace(/\D/g, ''), 10) || 0;
                
                if (numA !== numB) {
                    return isAsc ? numA - numB : numB - numA;
                }
                const comp = bedA.localeCompare(bedB, 'vi');
                return isAsc ? comp : -comp;
            }
            
            if (sortBy === 'DEPT') {
                const procA = procMap.get(a.procedureId);
                const procB = procMap.get(b.procedureId);
                const procDeptId_A = procA?.deptId || a.deptId;
                const procDeptId_B = procB?.deptId || b.deptId;
                const deptA = DEPARTMENTS.find(d => d.id === procDeptId_A)?.name || '';
                const deptB = DEPARTMENTS.find(d => d.id === procDeptId_B)?.name || '';
                const comp = deptA.localeCompare(deptB, 'vi');
                return isAsc ? comp : -comp;
            }
            
            if (sortBy === 'PROCEDURE') {
                const procA = procMap.get(a.procedureId);
                const procB = procMap.get(b.procedureId);
                const valA = procA?.name || '';
                const valB = procB?.name || '';
                const comp = valA.localeCompare(valB, 'vi');
                return isAsc ? comp : -comp;
            }
            
            if (sortBy === 'STAFF') {
                const staffA = staffMap.get(a.staffId);
                const staffB = staffMap.get(b.staffId);
                const valA = staffA?.name || '';
                const valB = staffB?.name || '';
                const comp = compareNamesByFirstName(valA, valB);
                return isAsc ? comp : -comp;
            }
            
            if (sortBy === 'TIME') {
                const valA = timeStringToMinutes(a.startTime);
                const valB = timeStringToMinutes(b.startTime);
                return isAsc ? valA - valB : valB - valA;
            }
            
            if (sortBy === 'MACHINE') {
                const valA = a.assignedMachineId || '';
                const valB = b.assignedMachineId || '';
                const comp = valA.localeCompare(valB);
                return isAsc ? comp : -comp;
            }
            
            return timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime);
        });
    }
    return enriched;
  }, [appointments, date, filterModifiedOnly, deviations, filterText, patients, staff, procedures, viewMode, sortBy, sortDir, headerPatientStatusFilters, headerPatientFilters, headerBedTypeFilters, headerDeptFilters, headerProcedureStatusFilters, headerProcedureFilters, headerStaffRoleFilters, headerStaffIdFilters, headerTimeShiftFilters, headerMachineFilters, currentDept, allDynamicConflicts]);

  const getStatusColor = (status: AppointmentStatus, isOutside: boolean, isIndependent: boolean = false, isCurrentDept: boolean = true) => {
    if (!isCurrentDept) return 'bg-slate-50 border-slate-200 text-slate-400 opacity-40 grayscale-[0.5]';
    
    if (status === AppointmentStatus.CONFLICT || isOutside) return `bg-rose-500 border-rose-700 text-white animate-blink shadow-[0_0_15px_rgba(244,63,94,0.5)] ${isIndependent ? 'opacity-70' : ''}`;
    return `bg-white border-blue-500 text-slate-700 shadow-sm shadow-blue-100 ${isIndependent ? 'opacity-60' : ''}`;
  };

  const getBarColor = (procedureId: string, status: string, isOutside: boolean, isIndependent: boolean = false, isCurrentDept: boolean = true) => {
      if (!isCurrentDept) return 'bg-slate-50 border-slate-200 text-slate-400 opacity-40 grayscale-[0.5]';
      
      if (status === 'CONFLICT' || isOutside) return `bg-rose-500 border-rose-700 text-white animate-blink shadow-[0_0_20px_rgba(244,63,94,0.6)] ${isIndependent ? 'opacity-70' : ''}`;
      
      const procColor = getProcedureColor(procedureId);
      return `${procColor.bg} ${procColor.text} shadow-sm ${isIndependent ? 'opacity-60' : ''}`;
  };

  const renderTimeRuler = (showLabels: boolean = true) => {
    const hours = [];
    for (let i = startHour; i <= endHour; i++) {
      hours.push(
        <div 
          key={i} 
          className={`absolute top-0 bottom-0 border-l ${showLabels ? 'border-slate-300' : 'border-slate-100'} text-[10px] text-slate-400 pl-1 select-none pointer-events-none flex items-end pb-1`}
          style={{ left: minutesToPixels((i - startHour) * 60, pixelsPerMinute) }}
        >
          {showLabels ? `${i}h` : ''}
        </div>
      );
    }
    return hours;
  };

  const handlePrintTimeline = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const formattedDate = new Date(date).toLocaleDateString('vi-VN');
    const deptName = currentDept?.name || 'YHCT';

    const getFirstName = (fullName: string) => {
        const parts = fullName.trim().split(' ');
        return parts[parts.length - 1] || '';
    };

    // Sort by patient first name then full name for printing as requested
    const sortedAppts = [...filteredAppointments].sort((a, b) => {
        const patientA = patients.find(p => p.id === a.patientId);
        const patientB = patients.find(p => p.id === b.patientId);
        
        const pA = patientA?.name || '';
        const pB = patientB?.name || '';
        
        const fnA = getFirstName(pA);
        const fnB = getFirstName(pB);
        
        const nameCmp = fnA.localeCompare(fnB);
        if (nameCmp !== 0) return nameCmp;
        
        const fullCmp = pA.localeCompare(pB);
        if (fullCmp !== 0) return fullCmp;

        return timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime);
    });

    const tableRows = sortedAppts.map((appt, idx) => {
      const devItem = deviations.find(d => d.id === appt.id);
      const isDeleted = !!appt.isDeleted || devItem?.type === 'DELETED';
      const patient = patients.find(p => p.id === appt.patientId);
      const staffMember = staff.find(s => s.id === appt.staffId);
      const procedure = procedures.find(p => p.id === appt.procedureId);
      const procedureDeptId = procedure?.deptId || appt.deptId;
      const performingDept = DEPARTMENTS.find(d => d.id === procedureDeptId);
      const dischargeTag = getPatientDischargeTag(patient);
      return `
        <tr style="${isDeleted ? 'opacity: 0.55; background-color: #f8fafc;' : ''}">
          <td>${idx + 1}</td>
          <td><b style="${isDeleted ? 'text-decoration: line-through; color: #64748b;' : ''}">${patient?.name || 'Không yêu cầu BN'}</b>${dischargeTag ? ` <span style="color:#64748b;font-size:11px;font-weight:normal;">(${dischargeTag})</span>` : ''}${isDeleted ? ' <span style="color:#e11d48;font-size:11px;">(Đã xóa)</span>' : ''}<br/><small>${patient ? `${patient.gender} • ${calculateAge(patient.dob)}t • ${patient.bedType || 'Nội trú'}` : '-'}</small></td>
          <td style="text-align:center">${patient ? `${patient.bedNumber} - P:${patient.roomNumber || '?'}` : '-'}</td>
          <td>${performingDept?.name || '-'}</td>
          <td style="${isDeleted ? 'text-decoration: line-through; color: #64748b;' : ''}">${procedure?.name || (isDeleted ? 'Lịch trình đã xóa' : 'Lịch trình không rõ')}</td>
          <td style="text-align:center">${timeStringToMinutes(appt.endTime) - timeStringToMinutes(appt.startTime)}p</td>
          <td>
            <span style="${isDeleted ? 'text-decoration: line-through; color: #64748b;' : ''}">${staffMember?.name || '-'}</span>
            ${appt.assistant1Id ? `<br/><small>Phụ 1: ${staff.find(s => s.id === appt.assistant1Id)?.name}</small>` : ''}
            ${appt.assistant2Id ? `<br/><small>Phụ 2: ${staff.find(s => s.id === appt.assistant2Id)?.name}</small>` : ''}
          </td>
          <td style="text-align:center;${isDeleted ? 'text-decoration: line-through; color: #64748b;' : ''}">${appt.startTime} - ${appt.endTime}</td>
          <td style="text-align:center">${appt.assignedMachineId ? appt.assignedMachineId.replace(/-/g, '') : ''}</td>
        </tr>
      `;
    }).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Timeline Tổng - ${formattedDate}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 20px; color: #1e293b; }
            .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #0ea5e9; padding-bottom: 20px; }
            .header h1 { margin: 0; color: #0ea5e9; text-transform: uppercase; letter-spacing: 2px; }
            .header p { margin: 5px 0 0; font-weight: bold; color: #64748b; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th { background-color: #f8fafc; color: #475569; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; }
            th, td { border: 1px solid #e2e8f0; padding: 12px 8px; text-align: left; font-size: 13px; }
            tr:nth-child(even) { background-color: #f8fafc; }
            .footer { margin-top: 30px; text-align: right; font-style: italic; font-size: 12px; color: #94a3b8; }
            @media print {
              .no-print { display: none; }
              body { padding: 0; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>Lịch Trình Tổng Quát</h1>
            <p>Khoa: ${deptName} | Ngày: ${formattedDate}</p>
          </div>
          <table>
            <thead>
              <tr>
                <th>STT</th>
                <th>Bệnh nhân</th>
                <th>Giường/Phòng</th>
                <th>Khoa thực hiện</th>
                <th>Lịch trình</th>
                <th>Thời lượng</th>
                <th>Nhân viên</th>
                <th>Thời gian</th>
                <th>Máy</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows}
            </tbody>
          </table>
          <div class="footer">
            Xuất lúc: ${new Date().toLocaleString('vi-VN', { hour12: false })} - Hospital medflow Systems
          </div>
          <script>
            window.onload = () => {
              window.print();
              setTimeout(() => window.close(), 500);
            }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const buildFilteredTimelineExportData = () => {
    const getFirstName = (fullName: string) => {
        const parts = fullName.trim().split(' ');
        return parts[parts.length - 1] || '';
    };

    // Sort by patient first name then full name for consistency
    const sortedAppts = [...filteredAppointments].sort((a, b) => {
        const patientA = patients.find(p => p.id === a.patientId);
        const patientB = patients.find(p => p.id === b.patientId);
        
        const pA = patientA?.name || '';
        const pB = patientB?.name || '';
        
        const fnA = getFirstName(pA);
        const fnB = getFirstName(pB);
        
        const nameCmp = fnA.localeCompare(fnB);
        if (nameCmp !== 0) return nameCmp;
        
        const fullCmp = pA.localeCompare(pB);
        if (fullCmp !== 0) return fullCmp;

        return timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime);
    });

    const csvData = sortedAppts.map((appt, idx) => {
      const devItem = deviations.find(d => d.id === appt.id);
      const isDeleted = !!appt.isDeleted || devItem?.type === 'DELETED';
      const patient = patients.find(p => p.id === appt.patientId);
      const staffMember = staff.find(s => s.id === appt.staffId);
      const procedure = procedures.find(p => p.id === appt.procedureId);
      const procedureDeptId = procedure?.deptId || appt.deptId;
      const performingDept = DEPARTMENTS.find(d => d.id === procedureDeptId);

      const noteText = isDeleted ? 'Xóa lịch trình' : (appt.notes || '');

      return {
        stt: idx + 1,
        patientCode: patient?.code || '',
        patientName: patient?.name || 'Không yêu cầu BN',
        patientInfo: patient ? `${patient.gender} • ${calculateAge(patient.dob)}t • ${patient.bedType || 'Nội trú'}` : '-',
        bedRoom: patient ? `${patient.bedNumber} - P:${patient.roomNumber || '?'}` : '-',
        dept: performingDept?.name || '-',
        procedure: procedure?.name || (isDeleted ? 'Lịch trình đã xóa' : 'Lịch trình không rõ'),
        duration: `${timeStringToMinutes(appt.endTime) - timeStringToMinutes(appt.startTime)}p`,
        staff: staffMember?.name || '-',
        assistant1: appt.assistant1Id ? staff.find(s => s.id === appt.assistant1Id)?.name : '',
        assistant2: appt.assistant2Id ? staff.find(s => s.id === appt.assistant2Id)?.name : '',
        time: `${appt.startTime} - ${appt.endTime}`,
        machine: appt.assignedMachineId ? appt.assignedMachineId.replace(/-/g, '') : '',
        note: noteText
      };
    });

    const headers = [
      { label: 'STT', key: 'stt' },
      { label: 'Mã bệnh án', key: 'patientCode' },
      { label: 'Bệnh nhân', key: 'patientName' },
      { label: 'Thông tin BN', key: 'patientInfo' },
      { label: 'Giường/Phòng', key: 'bedRoom' },
      { label: 'Khoa thực hiện', key: 'dept' },
      { label: 'Lịch trình', key: 'procedure' },
      { label: 'Thời lượng', key: 'duration' },
      { label: 'Nhân viên', key: 'staff' },
      { label: 'Phụ 1', key: 'assistant1' },
      { label: 'Phụ 2', key: 'assistant2' },
      { label: 'Thời gian', key: 'time' },
      { label: 'Máy', key: 'machine' },
      { label: 'Ghi chú', key: 'note' }
    ];

    return { csvData, headers };
  };

  const handleExportCSVTimeline = () => {
    const { csvData, headers } = buildFilteredTimelineExportData();
    downloadCSV(csvData, `Timeline_Tong_${date}.csv`, headers);
  };

  const handleCopyCSVTimeline = async () => {
    const { csvData, headers } = buildFilteredTimelineExportData();
    const ok = await copyTableToClipboard(csvData, headers);
    if (ok) {
      setCopiedCsv(true);
      setTimeout(() => setCopiedCsv(false), 2000);
    }
  };

  useEffect(() => {
    const handleExtensionReply = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'MEDFLOW_TIMELINE_HIS_SYNC_ACK') {
        setHisTimelineSyncBanner(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'ack',
            timedOut: false,
            message: msg.message || `Extension đã tiếp nhận ${prev.totalProcedures} thủ thuật và đang đồng bộ với HIS...`,
          };
        });
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'ack',
            timedOut: false,
            message: msg.message || 'Extension đã tiếp nhận danh sách thay đổi và đang đồng bộ với HIS...',
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_HIS_SYNC_PROGRESS') {
        setHisTimelineSyncBanner(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'progress',
            timedOut: false,
            percent: typeof msg.percent === 'number' ? msg.percent : prev.percent,
            message: msg.message || 'Đang đồng bộ thủ thuật sang VNPT-HIS...',
          };
        });
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'progress',
            timedOut: false,
            percent: typeof msg.percent === 'number' ? msg.percent : prev.percent,
            message: msg.message || 'Đang đồng bộ thay đổi sang VNPT-HIS...',
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_HIS_SYNC_DONE') {
        setHisTimelineSyncBanner(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'done',
            timedOut: false,
            percent: 100,
            message: msg.message || `Đã đồng bộ xong ${msg.syncedCount ?? prev.totalProcedures} thủ thuật với VNPT-HIS.`,
          };
        });
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'done',
            timedOut: false,
            percent: 100,
            message: msg.message || `Đã đồng bộ xong ${msg.syncedCount ?? ''} thay đổi với VNPT-HIS.`.trim(),
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_HIS_SYNC_ERROR') {
        setHisTimelineSyncBanner(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'error',
            timedOut: false,
            message: msg.error || msg.message || 'Extension báo lỗi khi đồng bộ với VNPT-HIS.',
          };
        });
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'error',
            timedOut: false,
            message: msg.error || msg.message || 'Extension báo lỗi khi đồng bộ thay đổi với VNPT-HIS.',
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_ACK') {
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'ack',
            timedOut: false,
            message: msg.message || 'Extension đã tiếp nhận danh sách thay đổi và đang đồng bộ với HIS...',
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_PROGRESS') {
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'progress',
            timedOut: false,
            percent: typeof msg.percent === 'number' ? msg.percent : prev.percent,
            message: msg.message || 'Đang đồng bộ thay đổi sang VNPT-HIS...',
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_DONE') {
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'done',
            timedOut: false,
            percent: 100,
            message: msg.message || `Đã đồng bộ xong ${msg.syncedCount ?? ''} thay đổi với VNPT-HIS.`.trim(),
          };
        });
      } else if (msg.type === 'MEDFLOW_TIMELINE_DEVIATIONS_SYNC_ERROR') {
        setDeviationsSyncStatus(prev => {
          if (!prev || (msg.requestId && msg.requestId !== prev.requestId)) return prev;
          return {
            ...prev,
            status: 'error',
            timedOut: false,
            message: msg.error || msg.message || 'Extension báo lỗi khi đồng bộ thay đổi với VNPT-HIS.',
          };
        });
      }
    };

    window.addEventListener('message', handleExtensionReply);
    return () => window.removeEventListener('message', handleExtensionReply);
  }, []);

  useEffect(() => {
    if (!hisTimelineSyncBanner || hisTimelineSyncBanner.status !== 'sent' || hisTimelineSyncBanner.timedOut) {
      return;
    }
    const timer = setTimeout(() => {
      setHisTimelineSyncBanner(prev =>
        prev && prev.status === 'sent' ? { ...prev, timedOut: true } : prev
      );
    }, 2500);
    return () => clearTimeout(timer);
  }, [hisTimelineSyncBanner]);

  useEffect(() => {
    if (!deviationsSyncStatus || deviationsSyncStatus.status !== 'sent' || deviationsSyncStatus.timedOut) {
      return;
    }
    const timer = setTimeout(() => {
      setDeviationsSyncStatus(prev =>
        prev && prev.status === 'sent' ? { ...prev, timedOut: true } : prev
      );
    }, 2500);
    return () => clearTimeout(timer);
  }, [deviationsSyncStatus]);

  const handleSendTimelineToExtension = () => {
    if (!currentDept) return;
    const payload = buildTimelineHisSyncPayload({
      currentDept,
      date,
      appointments: allAppointments || appointments,
      patients,
      staff,
      procedures,
      source: 'MEDFLOW_TIMELINE_BUTTON',
    });

    try {
      (window as any).__MEDFLOW_LAST_TIMELINE_SYNC__ = payload;
      window.postMessage(payload, '*');
      window.dispatchEvent(new CustomEvent('medflow-sync-timeline-procedures', { detail: payload }));
    } catch (e) {}

    setHisTimelineSyncBanner({
      status: 'sent',
      requestId: payload.requestId,
      totalProcedures: payload.totalProcedures,
      executionDateDisplay: payload.executionDateDisplay,
      deptName: payload.deptName,
      summaryByCategory: payload.summaryByCategory,
      timedOut: false,
    });
  };

  const handleSyncDeviationsToExtension = () => {
    if (!currentDept) return;
    const payload = buildTimelineDeviationsHisSyncPayload({
      currentDept,
      date,
      deviations,
      patients,
      staff,
      procedures,
      isExplicitSnapshot: baselineInfo.isExplicitSnapshot,
      source: 'MEDFLOW_DEVIATIONS_BUTTON',
    });

    try {
      (window as any).__MEDFLOW_LAST_TIMELINE_DEVIATIONS_SYNC__ = payload;
      window.postMessage(payload, '*');
      window.dispatchEvent(new CustomEvent('medflow-sync-timeline-deviations', { detail: payload }));
    } catch (e) {}

    setDeviationsSyncStatus({
      status: 'sent',
      requestId: payload.requestId,
      timedOut: false,
    });
    setDeviationsSyncModalPayload(payload);
  };

  if (viewMode === 'GENERAL') {
    return (
      <div className="flex flex-col h-full bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
        {/* Thanh công cụ gọn gàng phía trên Timeline */}
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2.5 flex-wrap shrink-0">
          {/* Cụm các nút bên trái: Bỏ lọc, In báo cáo, Xuất CSV, Kiểm tra lỗi */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Nút Bỏ lọc tất cả dạng biểu tượng */}
            {activeFiltersCount > 0 && (
              <button 
                type="button"
                onClick={handleClearAllFilters} 
                className="relative flex items-center justify-center w-9 h-9 bg-orange-600 hover:bg-orange-700 text-white border border-orange-700 rounded-xl transition-all shadow-xs active:scale-95 cursor-pointer shrink-0"
                title={`Bỏ tất cả các bộ lọc đang kích hoạt (${activeFiltersCount})`}
              >
                <div className="relative flex items-center justify-center">
                  <Filter size={15} className="text-white" />
                  <span className="absolute -bottom-1 -right-1.5 bg-white text-orange-600 rounded-full p-[1.5px] shadow-xs flex items-center justify-center ring-1 ring-orange-200">
                    <X size={9} strokeWidth={3.5} />
                  </span>
                </div>
                <span className="absolute -top-1.5 -right-1.5 min-w-[17px] h-[17px] px-1 text-[9px] font-black bg-white text-orange-700 rounded-full flex items-center justify-center border-2 border-orange-600 shadow-xs">
                  {activeFiltersCount}
                </span>
              </button>
            )}

            {/* Nút In báo cáo */}
            <button 
              type="button"
              onClick={handlePrintTimeline} 
              className="flex items-center justify-center w-9 h-9 bg-white border border-slate-200 rounded-xl text-slate-700 hover:bg-sky-50 hover:text-sky-600 hover:border-sky-300 transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0"
              title="In báo cáo Timeline"
            >
              <Printer size={16} />
            </button>

            {/* Nút Xuất CSV */}
            <button 
              type="button"
              onClick={handleExportCSVTimeline} 
              className="flex items-center justify-center w-9 h-9 bg-white border border-slate-200 rounded-xl text-emerald-600 hover:bg-emerald-50 hover:border-emerald-300 transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0"
              title="Xuất file CSV Timeline"
            >
              <FileText size={16} />
            </button>

            {/* Nút Copy bảng CSV (dạng bảng Excel/TSV) */}
            <button 
              type="button"
              onClick={handleCopyCSVTimeline} 
              className={`flex items-center justify-center w-9 h-9 border rounded-xl transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0 ${
                copiedCsv
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-white border-slate-200 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300'
              }`}
              title={copiedCsv ? 'Đã copy bảng CSV vào bộ nhớ tạm!' : 'Copy bảng đang lọc (dán trực tiếp vào Excel hoặc Extension)'}
            >
              {copiedCsv ? <Check size={16} /> : <Link2 size={16} />}
            </button>

            {/* Nút Đối chiếu file CSV thủ thuật VNPT-HIS */}
            {currentDept && (
              <button 
                type="button"
                onClick={() => setIsHisAuditModalOpen(true)} 
                className="flex items-center justify-center w-9 h-9 bg-white border border-slate-200 rounded-xl text-sky-600 hover:bg-sky-50 hover:border-sky-300 transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0"
                title="Đối chiếu file CSV thủ thuật VNPT-HIS với Timeline Khoa"
              >
                <Copy size={16} />
              </button>
            )}

            {/* Nút Kiểm tra lỗi */}
            {onRecheckConflicts && (
              <button 
                type="button"
                onClick={onRecheckConflicts} 
                className="flex items-center justify-center w-9 h-9 bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 rounded-xl transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0"
                title="Kiểm tra lại toàn bộ xung đột lịch"
              >
                <AlertTriangle size={16} />
              </button>
            )}

            {/* Nút Đồng bộ HIS toàn khoa gửi sang Extension */}
            {currentDept && (
              <>
                <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />
                <button
                  type="button"
                  onClick={handleSendTimelineToExtension}
                  className={`flex items-center gap-1.5 h-9 px-3 border rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer shrink-0 whitespace-nowrap ${
                    hisTimelineSyncBanner?.status === 'done'
                      ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                      : hisTimelineSyncBanner?.status === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                        : 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100 hover:border-sky-300'
                  }`}
                  title={`Bắn toàn bộ thủ thuật ${currentDept.name} ngày ${formatDateVi(date)} (kèm ngày thực hiện & loại thủ thuật) sang Extension đồng bộ HIS`}
                >
                  {hisTimelineSyncBanner?.status === 'ack' || hisTimelineSyncBanner?.status === 'progress' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : hisTimelineSyncBanner?.status === 'done' ? (
                    <Check size={15} />
                  ) : (
                    <Link2 size={15} />
                  )}
                  <span>Đồng bộ HIS</span>
                </button>
              </>
            )}
          </div>

          {/* Nhóm 3 nút gộp thành 1 cụm chuyển sang bên phải: Lọc biến động, Lịch sử chỉnh sửa, Lưu phiên bản */}
          {currentDept && (
            <div className="flex items-center bg-amber-50/80 border border-amber-200/90 rounded-2xl p-1 shadow-2xs shrink-0 ml-auto">
              {/* Nút Lọc biến động */}
              <button 
                type="button"
                onClick={handleToggleFilterModifiedOnly} 
                className={`relative flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 cursor-pointer ${
                  filterModifiedOnly 
                    ? 'bg-amber-600 text-white shadow-xs shadow-amber-600/30' 
                    : 'text-amber-700 hover:bg-amber-100/90 active:scale-95'
                }`}
                title={filterModifiedOnly ? "Đang bật: Chỉ lọc lịch biến động (Bấm để tắt)" : (deviations.length > 0 ? `Lọc lịch biến động (${deviations.length})` : "Lọc lịch biến động")}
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

              {/* Vách ngăn */}
              <div className="w-px h-5 bg-amber-200/80 mx-0.5" />

              {/* Nút Lịch sử chỉnh sửa */}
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

              {/* Nút Lưu phiên bản */}
              {onSaveScheduleSnapshot && (
                <button 
                  type="button"
                  onClick={async () => {
                    setIsSavingSnapshot(true);
                    try {
                      await onSaveScheduleSnapshot(currentDept.id, date);
                      const deptAppts = appointments.filter(a => a.deptId === currentDept.id && a.date === date);
                      setSessionBaseline(currentDept.id, date, deptAppts);
                      setFilterModifiedOnly(false);
                    } finally {
                      setIsSavingSnapshot(false);
                    }
                  }} 
                  disabled={isSavingSnapshot}
                  className="relative flex items-center justify-center w-9 h-9 rounded-xl text-sky-700 hover:bg-sky-100/90 transition-all duration-200 active:scale-95 cursor-pointer disabled:opacity-50"
                  title="Lưu lại phiên bản chốt hiện tại làm mốc so sánh biến động"
                >
                  {isSavingSnapshot ? <Loader2 size={16} className="animate-spin text-sky-600" /> : <BookmarkCheck size={16} className="text-sky-600" />}
                </button>
              )}

              {/* Vách ngăn */}
              <div className="w-px h-5 bg-amber-200/80 mx-0.5" />

              {/* Nút Xem thay đổi & Bắn sang Extension đồng bộ HIS */}
              <button
                type="button"
                onClick={handleSyncDeviationsToExtension}
                className="relative flex items-center justify-center w-9 h-9 rounded-xl text-indigo-700 hover:bg-indigo-100/80 transition-all duration-200 active:scale-95 cursor-pointer"
                title={`Xem thay đổi thủ thuật và bắn sang Extension đồng bộ HIS${deviations.length > 0 ? ` (${deviations.length} thay đổi)` : ''}`}
              >
                <Link2 size={16} className="text-indigo-700" />
                {deviations.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-indigo-600 text-white text-[9px] font-black rounded-full flex items-center justify-center border-2 border-white shadow-2xs">
                    {deviations.length}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        {hisTimelineSyncBanner && (
          <div className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 flex-wrap shrink-0 ${
            hisTimelineSyncBanner.status === 'done'
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
              : hisTimelineSyncBanner.status === 'error'
                ? 'bg-rose-50/80 border-rose-200 text-rose-800'
                : 'bg-sky-50/70 border-sky-200 text-slate-700'
          }`}>
            <div className="flex items-center gap-2.5 flex-wrap tabular-nums">
              <span className="font-bold">
                {hisTimelineSyncBanner.status === 'done'
                  ? (hisTimelineSyncBanner.message || `Đã đồng bộ xong ${hisTimelineSyncBanner.totalProcedures} thủ thuật với HIS`)
                  : hisTimelineSyncBanner.status === 'error'
                    ? (hisTimelineSyncBanner.message || 'Lỗi đồng bộ với Extension / HIS')
                    : (hisTimelineSyncBanner.message || `Đã bắn ${hisTimelineSyncBanner.totalProcedures} thủ thuật toàn khoa sang Extension`)}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-medium text-slate-600">
                Ngày thực hiện: <strong className="text-slate-900">{hisTimelineSyncBanner.executionDateDisplay}</strong>
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-600">
                Lâm sàng: <strong className="text-slate-900">{hisTimelineSyncBanner.summaryByCategory['Lâm sàng'] || 0}</strong>
                {' · '}
                Hành chính: <strong className="text-slate-900">{hisTimelineSyncBanner.summaryByCategory['Hành chính'] || 0}</strong>
                {(hisTimelineSyncBanner.summaryByCategory['Cận lâm sàng'] || 0) > 0 && (
                  <>
                    {' · '}
                    Cận lâm sàng: <strong className="text-slate-900">{hisTimelineSyncBanner.summaryByCategory['Cận lâm sàng']}</strong>
                  </>
                )}
                {(hisTimelineSyncBanner.summaryByCategory['Khác'] || 0) > 0 && (
                  <>
                    {' · '}
                    Khác: <strong className="text-slate-900">{hisTimelineSyncBanner.summaryByCategory['Khác']}</strong>
                  </>
                )}
              </span>
              {typeof hisTimelineSyncBanner.percent === 'number' && hisTimelineSyncBanner.status === 'progress' && (
                <>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-bold text-sky-700">{hisTimelineSyncBanner.percent}%</span>
                </>
              )}
              {hisTimelineSyncBanner.timedOut && (
                <>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-amber-700 font-medium">Chưa thấy Extension phản hồi ACK</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowHisExtensionGuide(true)}
                className="flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-sky-300 hover:text-sky-700 rounded-lg text-[11px] font-bold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Code2 size={13} />
                <span>Cấu trúc & Mã Extension</span>
              </button>
              <button
                type="button"
                onClick={() => setHisTimelineSyncBanner(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 transition-colors cursor-pointer"
                title="Đóng thông báo"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto scrollbar-thin scrollbar-thumb-slate-300 relative">
          {(() => {
            const isPatientFilterOpen = openFilterId === 'pStatus' || openFilterId === 'patient';
            const isBedFilterOpen = openFilterId === 'bedType';
            const isDeptFilterOpen = openFilterId === 'dept';
            const isProcFilterOpen = openFilterId === 'procStatus' || openFilterId === 'procedure';
            const isStaffFilterOpen = openFilterId === 'staffRole' || openFilterId === 'staff';
            const isTimeFilterOpen = openFilterId === 'timeShift';
            const isMachineFilterOpen = openFilterId === 'machine';

            return (
              <table className="min-w-max w-full text-sm border-collapse">
                <thead className="bg-slate-50 text-slate-700 font-extrabold sticky top-0 z-50 shadow-sm border-b border-slate-200 uppercase text-sm tracking-wide">
                  <tr className="divide-x divide-slate-200 h-12 select-none">
                    <th 
                      onClick={() => {
                        if (sortBy === 'PATIENT_GROUP') {
                          setSortBy('PATIENT_NAME');
                          setSortDir('asc');
                        } else if (sortBy === 'PATIENT_NAME' && sortDir === 'asc') {
                          setSortBy('PATIENT_NAME');
                          setSortDir('desc');
                        } else if (sortBy === 'PATIENT_NAME' && sortDir === 'desc') {
                          setSortBy('PATIENT_GROUP');
                          setSortDir('asc');
                        } else {
                          setSortBy('PATIENT_NAME');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[220px] min-w-[220px] max-w-[220px] sticky left-0 bg-slate-50 ${isPatientFilterOpen ? 'z-[150]' : 'z-30'} text-left cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200`}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-2">
                          <span>Bệnh nhân</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors">
                            {sortBy === 'PATIENT_GROUP' ? (
                              <span className="flex items-center gap-1 text-[10px] font-bold text-primary uppercase bg-primary/10 px-1.5 py-0.5 rounded">
                                Nhóm
                              </span>
                            ) : sortBy === 'PATIENT_NAME' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1 w-full" onClick={(e) => e.stopPropagation()}>
                          <HeaderMultiSelect
                            id="pStatus"
                            openFilterId={openFilterId}
                            setOpenFilterId={setOpenFilterId}
                            placeholder="Trạng thái..."
                            options={[
                              { id: 'TREATING', label: 'Đang điều trị' },
                              { id: 'DISCHARGED', label: 'Đã ra viện' }
                            ]}
                            selectedIds={headerPatientStatusFilters}
                            onChange={setHeaderPatientStatusFilters}
                          />
                          <HeaderMultiSelect
                            id="patient"
                            openFilterId={openFilterId}
                            setOpenFilterId={setOpenFilterId}
                            placeholder="Lọc bệnh nhân..."
                            options={activePatients.map(p => ({
                              id: p.id,
                              label: p.name
                            }))}
                            selectedIds={headerPatientFilters}
                            onChange={setHeaderPatientFilters}
                            showSearch={true}
                          />
                        </div>
                      </div>
                    </th>
                    <th 
                      onClick={() => {
                        if (sortBy === 'BED') {
                          setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy('BED');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[140px] min-w-[140px] max-w-[140px] sticky left-[220px] bg-slate-50 ${isBedFilterOpen ? 'z-[150]' : 'z-30'} text-center cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200`}
                    >
                      <div className="flex flex-col items-center justify-center gap-1">
                        <div className="flex items-center gap-1">
                          <span>Giường/Phòng</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors shrink-0">
                            {sortBy === 'BED' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <HeaderMultiSelect
                          id="bedType"
                          openFilterId={openFilterId}
                          setOpenFilterId={setOpenFilterId}
                          placeholder="Lọc giường..."
                          options={[
                            { id: 'Nội trú', label: 'Nội trú' },
                            { id: 'Nội trú ban ngày', label: 'Nội trú ban ngày' },
                            { id: 'Khác', label: 'Khác' }
                          ]}
                          selectedIds={headerBedTypeFilters}
                          onChange={setHeaderBedTypeFilters}
                        />
                      </div>
                    </th>
                    <th 
                      onClick={() => {
                        if (sortBy === 'DEPT') {
                          setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy('DEPT');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[140px] min-w-[140px] max-w-[140px] sticky left-[360px] bg-slate-50 ${isDeptFilterOpen ? 'z-[150]' : 'z-30'} text-left cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200`}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-1">
                          <span>Khoa thực hiện</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors shrink-0">
                            {sortBy === 'DEPT' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <HeaderMultiSelect
                          id="dept"
                          openFilterId={openFilterId}
                          setOpenFilterId={setOpenFilterId}
                          placeholder="Lọc khoa..."
                          options={activeDepartments.map(d => ({
                            id: d.id,
                            label: d.name
                          }))}
                          selectedIds={headerDeptFilters}
                          onChange={setHeaderDeptFilters}
                          showSearch={true}
                        />
                      </div>
                    </th>
                    <th 
                      onClick={() => {
                        if (sortBy === 'PROCEDURE') {
                          setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy('PROCEDURE');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[220px] min-w-[220px] max-w-[220px] sticky left-[500px] bg-slate-50 ${isProcFilterOpen ? 'z-[150]' : 'z-30'} text-left cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200`}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-1">
                          <span>Lịch trình & Cảnh báo</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors shrink-0">
                            {sortBy === 'PROCEDURE' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1 w-full" onClick={(e) => e.stopPropagation()}>
                          <HeaderMultiSelect
                            id="procStatus"
                            openFilterId={openFilterId}
                            setOpenFilterId={setOpenFilterId}
                            placeholder="Cảnh báo..."
                            options={[
                              { id: 'ERROR', label: 'Lịch trình lỗi ⚠️' },
                              { id: 'NO_ERROR', label: 'Lịch trình an toàn ✅' }
                            ]}
                            selectedIds={headerProcedureStatusFilters}
                            onChange={setHeaderProcedureStatusFilters}
                          />
                          <HeaderMultiSelect
                            id="procedure"
                            openFilterId={openFilterId}
                            setOpenFilterId={setOpenFilterId}
                            placeholder="Lọc lịch trình..."
                            options={activeProcedures.map(p => ({
                              id: p.id,
                              label: p.name
                            }))}
                            selectedIds={headerProcedureFilters}
                            onChange={setHeaderProcedureFilters}
                            showSearch={true}
                          />
                        </div>
                      </div>
                    </th>
                    <th 
                      onClick={() => {
                        if (sortBy === 'STAFF') {
                          setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy('STAFF');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[200px] min-w-[200px] max-w-[200px] sticky left-[720px] bg-slate-50 ${isStaffFilterOpen ? 'z-[150]' : 'z-30'} text-left cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200`}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-1">
                          <span>Nhân viên</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors shrink-0">
                            {sortBy === 'STAFF' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1 w-full">
                          <HeaderMultiSelect
                            id="staffRole"
                            openFilterId={openFilterId}
                            setOpenFilterId={setOpenFilterId}
                            placeholder="Lọc vai trò..."
                            options={[
                              { id: 'MAIN', label: 'Người chính' },
                              { id: 'ASST1', label: 'Phụ 1' },
                              { id: 'ASST2', label: 'Phụ 2' }
                            ]}
                            selectedIds={headerStaffRoleFilters}
                            onChange={setHeaderStaffRoleFilters}
                          />
                          <HeaderMultiSelect
                            id="staff"
                            openFilterId={openFilterId}
                            setOpenFilterId={setOpenFilterId}
                            placeholder="Lọc nhân viên..."
                            options={activeStaff.map(s => ({
                              id: s.id,
                              label: s.name
                            }))}
                            selectedIds={headerStaffIdFilters}
                            onChange={setHeaderStaffIdFilters}
                            showSearch={true}
                          />
                        </div>
                      </div>
                    </th>
                    <th 
                      onClick={() => {
                        if (sortBy === 'TIME') {
                          setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy('TIME');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[110px] min-w-[110px] max-w-[110px] sticky left-[920px] bg-slate-50 ${isTimeFilterOpen ? 'z-[150]' : 'z-30'} text-center cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200`}
                    >
                      <div className="flex flex-col items-center justify-center gap-1">
                        <div className="flex items-center gap-1">
                          <span>Thời gian</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors shrink-0">
                            {sortBy === 'TIME' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <HeaderMultiSelect
                          id="timeShift"
                          openFilterId={openFilterId}
                          setOpenFilterId={setOpenFilterId}
                          placeholder="Lọc ca..."
                          align="right"
                          options={[
                            { id: 'MORNING', label: 'Sáng (0h-12h)' },
                            { id: 'AFTERNOON', label: 'Chiều (12h-24h)' }
                          ]}
                          selectedIds={headerTimeShiftFilters}
                          onChange={setHeaderTimeShiftFilters}
                        />
                      </div>
                    </th>
                    <th 
                      onClick={() => {
                        if (sortBy === 'MACHINE') {
                          setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy('MACHINE');
                          setSortDir('asc');
                        }
                      }}
                      className={`p-3 w-[110px] min-w-[110px] max-w-[110px] sticky left-[1030px] bg-slate-50 ${isMachineFilterOpen ? 'z-[150]' : 'z-30'} text-center cursor-pointer hover:bg-slate-100 transition-colors group border-r border-slate-200 shadow-[2px_0_5px_rgba(0,0,0,0.05)]`}
                    >
                      <div className="flex flex-col items-center justify-center gap-1">
                        <div className="flex items-center gap-1">
                          <span>Máy</span>
                          <span className="text-slate-400 group-hover:text-slate-600 transition-colors shrink-0">
                            {sortBy === 'MACHINE' ? (
                              sortDir === 'asc' ? <ChevronUp size={14} className="text-primary font-bold inline-block" /> : <ChevronDown size={14} className="text-primary font-bold inline-block" />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-45 group-hover:opacity-100 inline-block" />
                            )}
                          </span>
                        </div>
                        <HeaderMultiSelect
                          id="machine"
                          openFilterId={openFilterId}
                          setOpenFilterId={setOpenFilterId}
                          placeholder="Lọc máy..."
                          align="right"
                          options={[
                            { id: 'NoMachine', label: 'Không dùng máy' },
                            ...activeMachines.map(m => ({
                              id: m,
                              label: m
                            }))
                          ]}
                          selectedIds={headerMachineFilters}
                          onChange={setHeaderMachineFilters}
                        />
                      </div>
                    </th>
                    <th className="p-0 min-w-[800px] relative bg-slate-100/50">
                       <div className="h-full w-full relative" style={{ width: timelineWidth }}>
                            {renderTimeRuler(true)}
                       </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-slate-100">
              {filteredAppointments.map((appt, idx) => {
                const devItem = deviations.find(d => d.id === appt.id);
                const isDeleted = !!appt.isDeleted || devItem?.type === 'DELETED';
                const patient = patients.find(p => p.id === appt.patientId);
                const staffMember = staff.find(s => s.id === appt.staffId);
                const procedure = procedures.find(p => p.id === appt.procedureId);
                const procedureDeptId = procedure?.deptId || appt.deptId;
                const performingDept = DEPARTMENTS.find(d => d.id === procedureDeptId);

                // Fix length errors: validate start and end times properly
                const rawStartMin = timeStringToMinutes(appt.startTime);
                const rawEndMin = timeStringToMinutes(appt.endTime);
                const procDuration = procedure?.durationMinutes || 30;

                let startMin = isNaN(rawStartMin) ? 0 : rawStartMin;
                let endMin = rawEndMin;

                // If endTime is missing, corrupted, or not strictly after start time, calculate based on procedure duration
                if (isNaN(endMin) || endMin <= startMin) {
                  endMin = startMin + procDuration;
                }

                const duration = Math.max(endMin - startMin, 5);
                const exactWidth = minutesToPixels(duration, pixelsPerMinute);
                const left = minutesToPixels(startMin, pixelsPerMinute);
                const isOutside = !isDeleted && !isInsideOfficeHours(startMin, endMin);
                
                const dynamicConflicts = !isDeleted ? (allDynamicConflicts.get(appt.id) || []) : [];
                const hasConflict = dynamicConflicts.some(c => c.level === 1);
                const displayConflictDetails = dynamicConflicts;

                // Format start and end time text strings cleanly (HH:MM)
                const displayStartTime = appt.startTime || minutesToTimeString(startMin);
                const displayEndTime = (appt.endTime && rawEndMin > startMin) ? appt.endTime : minutesToTimeString(endMin);

                const procedureName = procedure?.name || (isDeleted ? 'Lịch trình đã xóa' : 'Lịch trình không rõ');
                // Đảm bảo thẻ có độ dài tối thiểu đủ để hiển thị đầy đủ 100% tên thủ thuật (không bị cắt bớt thành dấu 3 chấm ...)
                const minNameWidth = Math.max(Math.ceil(procedureName.length * 8.5) + 24, 90);
                const cardWidth = Math.max(exactWidth, minNameWidth);
                
                const isBgHighlight = hasConflict || isOutside;
                const stickyCellBg = isDeleted 
                  ? 'bg-slate-50/90' 
                  : (isBgHighlight ? 'bg-[#fff5f5]' : 'bg-white');
                const stickyCellHover = isDeleted 
                  ? 'group-hover:bg-slate-100/90' 
                  : (isBgHighlight ? 'group-hover:bg-rose-100/60' : 'group-hover:bg-slate-50');
                
                const marqueeContent = `(${procedureName}) ${displayStartTime} - ${displayEndTime}, ${staffMember?.name}${appt.assistant1Id ? `, Phụ 1: ${staff.find(s => s.id === appt.assistant1Id)?.name}` : ''}${appt.assistant2Id ? `, Phụ 2: ${staff.find(s => s.id === appt.assistant2Id)?.name}` : ''}${appt.assignedMachineId ? `, Máy: ${appt.assignedMachineId.replace(/-/g, '')}` : ''}`;

                return (
                  <tr key={appt.id} className={`hover:bg-slate-50 transition-all group min-h-[5rem] ${
                    isDeleted 
                      ? 'bg-slate-50/70 opacity-60 hover:opacity-85' 
                      : (hasConflict || isOutside ? 'bg-rose-50/20' : '')
                  }`}>
                    <td className={`p-3 font-medium text-slate-800 sticky left-0 ${stickyCellBg} ${stickyCellHover} z-20 border-r border-slate-100 w-[220px] min-w-[220px] max-w-[220px]`}>
                        <div className="flex flex-col">
                            <span className={`font-bold text-sm ${isDeleted ? 'text-slate-400 line-through' : 'text-primary'}`}>
                              {patient?.name || 'Không yêu cầu BN'} {(() => {
                                if (isDeleted) {
                                  return <span className="text-rose-500 font-semibold no-underline text-xs ml-1">(Đã xóa)</span>;
                                }
                                if (!patient) return null;
                                const dischargeTag = getPatientDischargeTag(patient);
                                if (dischargeTag) {
                                  return <span className="text-slate-400 font-normal ml-1">({dischargeTag})</span>;
                                }
                                return null;
                              })()}
                            </span>
                            <div className="flex items-center gap-2 mt-1">
                                <span className={`text-xs ${isDeleted ? 'text-slate-400' : 'text-slate-500 font-bold'}`}>{patient ? `${patient.gender} • ${calculateAge(patient.dob)} tuổi` : '-'}</span>
                                {patient?.bedType && (
                                    <span className={`text-[10px] font-black px-1.5 py-0.5 rounded uppercase ${
                                      isDeleted 
                                        ? 'bg-slate-100 text-slate-400'
                                        : patient.bedType === 'Nội trú ban ngày' 
                                        ? 'bg-amber-100 text-amber-700' 
                                        : patient.bedType === 'Ngoại trú'
                                        ? 'bg-blue-100 text-blue-700'
                                        : patient.bedType === 'Khác'
                                        ? 'bg-purple-100 text-purple-700'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}>
                                        {patient.bedType}
                                    </span>
                                )}
                            </div>
                        </div>
                    </td>
                    <td className={`p-3 text-center sticky left-[220px] ${stickyCellBg} ${stickyCellHover} z-20 border-r border-slate-100 w-[140px] min-w-[140px] max-w-[140px]`}>
                        <div className={`inline-flex items-center gap-1.5 ${isDeleted ? 'bg-slate-100/70 text-slate-400 line-through' : 'bg-slate-100 text-slate-600'} px-2 py-1.5 rounded text-xs font-bold`}>
                            <Bed size={14} /> {patient ? `${patient.bedNumber} - P:${patient.roomNumber || '?'}` : '-'}
                        </div>
                    </td>
                    <td className={`p-3 sticky left-[360px] ${stickyCellBg} ${stickyCellHover} z-20 border-r border-slate-100 w-[140px] min-w-[140px] max-w-[140px]`}>
                        <div className="flex flex-col">
                            <span className={`font-black text-xs ${isDeleted ? 'text-slate-400' : 'text-primary'} uppercase leading-tight`}>{performingDept?.name || '-'}</span>
                            {patient && patient.admittedByDeptId && patient.admittedByDeptId !== procedureDeptId && (
                              <span className="text-[10px] font-bold text-slate-400 mt-0.5 truncate" title={`Khoa tiếp nhận BN: ${DEPARTMENTS.find(d => d.id === patient.admittedByDeptId)?.name || patient.admittedByDeptId}`}>
                                Từ: {DEPARTMENTS.find(d => d.id === patient.admittedByDeptId)?.name || patient.admittedByDeptId}
                              </span>
                            )}
                        </div>
                    </td>
                    <td 
                      onClick={() => !isDeleted && onAppointmentClick(appt)}
                      className={`p-3 sticky left-[500px] ${stickyCellBg} ${stickyCellHover} z-20 border-r border-slate-100 w-[220px] min-w-[220px] max-w-[220px] ${isDeleted ? 'cursor-default' : 'cursor-pointer hover:opacity-85 transition-opacity'}`}
                    >
                        <div className={`flex flex-col gap-1 p-2 rounded-xl border ${
                          isDeleted 
                            ? 'bg-slate-100/90 border-dashed border-slate-300 text-slate-500' 
                            : getProcedureColor(appt.procedureId).bg
                        }`}>
                            <div className="flex items-center justify-between gap-1 flex-wrap">
                              <span className={`font-bold text-xs ${
                                isDeleted 
                                  ? 'text-slate-500 line-through' 
                                  : (hasConflict || isOutside ? 'text-rose-700 font-extrabold' : getProcedureColor(appt.procedureId).text)
                              }`}>
                                {procedure?.name || (isDeleted ? 'Lịch trình đã xóa' : 'Lịch trình không rõ')}
                              </span>
                              {isDeleted ? (
                                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full border shrink-0 bg-rose-50 text-rose-600 border-rose-200">
                                  ✕ Xóa lịch trình
                                </span>
                              ) : devItem && (
                                <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full border shrink-0 ${
                                  devItem.type === 'NEW' ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-amber-50 text-amber-700 border-amber-300'
                                }`}>
                                  {devItem.type === 'NEW' ? '+ Mới' : '✎ Đã sửa'}
                                </span>
                              )}
                            </div>
                            {isOutside && (
                                <div className="flex items-center gap-1 text-[10px] text-amber-600 font-black uppercase tracking-tight">
                                    <Clock size={11} /> Ngoài giờ HC
                                </div>
                            )}
                            {hasConflict && displayConflictDetails && displayConflictDetails.map((msg, mIdx) => {
                                const isStr = typeof msg === 'string';
                                const message = isStr ? msg : msg.message;
                                const level = isStr ? 1 : msg.level;
                                
                                let bgClass = 'bg-rose-50 border-rose-200 text-rose-700';
                                let iconColor = 'text-rose-500';
                                
                                if (level === 2) {
                                    bgClass = 'bg-amber-50 border-amber-200 text-amber-700';
                                    iconColor = 'text-amber-500';
                                } else if (level === 3) {
                                    bgClass = 'bg-blue-50 border-blue-200 text-blue-700';
                                    iconColor = 'text-blue-500';
                                }

                                return (
                                    <div key={mIdx} className={`flex items-start gap-1 text-[10px] font-bold p-1 px-1.5 rounded-md border shadow-[0_1px_2px_rgba(0,0,0,0.02)] mt-0.5 leading-tight ${bgClass}`} title={message}>
                                        <AlertTriangle size={11} className={`${iconColor} shrink-0 mt-0.5`} strokeWidth={2.5} />
                                        <span className="break-words">{message}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </td>
                    <td className={`p-3 sticky left-[720px] ${stickyCellBg} ${stickyCellHover} z-20 border-r border-slate-100 text-slate-600 w-[200px] min-w-[200px] max-w-[200px]`}>
                        <div className="flex flex-col gap-1.5">
                            <span className={`font-bold text-sm ${isDeleted ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{staffMember?.name}</span>
                            {appt.assistant1Id && <span className={`text-xs ${isDeleted ? 'text-slate-400' : 'text-slate-500'}`}>Phụ 1: <span className={`font-medium ${isDeleted ? 'text-slate-400' : 'text-slate-700'}`}>{staff.find(s => s.id === appt.assistant1Id)?.name}</span></span>}
                            {appt.assistant2Id && <span className={`text-xs ${isDeleted ? 'text-slate-400' : 'text-slate-500'}`}>Phụ 2: <span className={`font-medium ${isDeleted ? 'text-slate-400' : 'text-slate-700'}`}>{staff.find(s => s.id === appt.assistant2Id)?.name}</span></span>}
                        </div>
                    </td>
                    <td className={`p-3 text-center font-mono sticky left-[920px] ${stickyCellBg} ${stickyCellHover} z-20 text-sm font-semibold border-r border-slate-100 w-[110px] min-w-[110px] max-w-[110px] ${isDeleted ? 'text-slate-400 line-through' : ''}`}>
                        {displayStartTime} - {displayEndTime}
                    </td>
                    <td className={`p-3 text-center sticky left-[1030px] ${stickyCellBg} ${stickyCellHover} z-20 border-r border-slate-100 w-[110px] min-w-[110px] max-w-[110px] shadow-[2px_0_5px_rgba(0,0,0,0.05)]`}>
                       {appt.assignedMachineId ? (
                         <span className={`px-2.5 py-1 rounded text-xs font-bold border ${isDeleted ? 'bg-slate-100 text-slate-400 border-slate-200' : 'bg-indigo-50 text-indigo-700 border-indigo-100'}`}>
                            {appt.assignedMachineId.replace(/-/g, '')}
                         </span>
                       ) : null}
                    </td>
                    <td className="p-0 relative bg-slate-50/20">
                      <div className="relative h-full w-full" style={{ width: timelineWidth }}>
                        {renderTimeRuler(false)}
                        {!isDeleted && procedure?.restMinutes ? (
                          <div 
                            className="absolute top-1/2 -translate-y-1/2 rounded-r-lg border-y-2 border-r-2 border-slate-200 bg-slate-200/50 flex items-center overflow-hidden z-0 pointer-events-none"
                            style={{ left: left + cardWidth - 4, width: minutesToPixels(procedure.restMinutes, pixelsPerMinute) + 4, height: 38 }}
                          >
                             <div className="px-2 pl-12 text-[9px] font-bold text-slate-500 whitespace-nowrap">Nghỉ {procedure.restMinutes}p</div>
                          </div>
                        ) : null}
                        <div 
                          onClick={() => !isDeleted ? onAppointmentClick(appt) : undefined} 
                          className={`absolute top-1/2 -translate-y-1/2 rounded-lg border shadow-xs flex items-center justify-center px-2 transition-all z-10 ${
                            isDeleted 
                              ? 'bg-slate-200/50 text-slate-500 border-dashed border-2 border-slate-400 opacity-40 shadow-none cursor-default backdrop-blur-[1px] hover:opacity-75' 
                              : `cursor-pointer hover:z-30 hover:scale-[1.02] hover:shadow-md ${getBarColor(appt.procedureId, hasConflict ? 'CONFLICT' : appt.status, isOutside, procedures.find(p => p.id === appt.procedureId)?.isIndependent, !currentDept || appt.deptId === currentDept.id)}`
                          }`} 
                          style={{ left, width: cardWidth, minWidth: 'max-content', height: 38 }}
                          title={isDeleted ? `[ĐÃ XÓA LỊCH TRÌNH] ${displayStartTime} - ${displayEndTime}: ${procedureName}` : `${displayStartTime} - ${displayEndTime}: ${procedureName}`}
                        >
                          {/* Giờ bắt đầu cho ra bên ngoài và ở phía trước thẻ */}
                          <div className="absolute right-[calc(100%+4px)] top-1/2 -translate-y-1/2 select-none z-20 flex items-center pointer-events-none">
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold whitespace-nowrap shadow-2xs border ${
                              isDeleted 
                                ? 'bg-slate-100 text-slate-400 border-dashed border-slate-300 opacity-60'
                                : (hasConflict || isOutside 
                                    ? 'bg-rose-50 text-rose-700 border-rose-200' 
                                    : 'bg-white/95 text-slate-700 border-slate-200/90')
                            }`}>
                              {displayStartTime}
                            </span>
                          </div>

                          {/* Bên trong thẻ: HIỆN TOÀN BỘ TÊN THỦ THUẬT */}
                          <span className={`font-bold text-[10.5px] sm:text-[11px] leading-tight whitespace-nowrap text-center select-none px-1 ${
                            isDeleted ? 'line-through text-slate-500 italic' : ''
                          }`}>
                            {procedureName} {isDeleted ? '(Đã xóa)' : ''}
                          </span>

                          {/* Giờ kết thúc cho ra bên ngoài và ở phía sau thẻ */}
                          <div className="absolute left-[calc(100%+4px)] top-1/2 -translate-y-1/2 select-none z-20 flex items-center pointer-events-none">
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold whitespace-nowrap shadow-2xs border ${
                              isDeleted 
                                ? 'bg-slate-100 text-slate-400 border-dashed border-slate-300 opacity-60'
                                : (hasConflict || isOutside 
                                    ? 'bg-rose-50 text-rose-700 border-rose-200' 
                                    : 'bg-white/95 text-slate-700 border-slate-200/90')
                            }`}>
                              {displayEndTime}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredAppointments.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-16 px-4 bg-slate-50/50">
                    <div className="max-w-md mx-auto space-y-3">
                      {filterModifiedOnly ? (
                        <>
                          <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                            <CheckCircle2 size={24} />
                          </div>
                          <div className="text-sm font-extrabold text-slate-700">Không có biến động nào trong phiên này</div>
                          <p className="text-xs text-slate-500">Mọi lịch trình đều đang khớp hoàn toàn với mốc chuẩn. Khi có thao tác dời giờ, đổi nhân sự hoặc thêm mới ca, các lịch trình đó sẽ xuất hiện tại đây.</p>
                          <button 
                            onClick={() => setFilterModifiedOnly(false)} 
                            className="px-4 py-2 bg-slate-800 text-white text-xs font-bold rounded-xl hover:bg-slate-900 transition-all shadow-sm"
                          >
                            Hiển thị toàn bộ lịch trình
                          </button>
                        </>
                      ) : (
                        <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Không tìm thấy lịch trình phù hợp với bộ lọc</div>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          );
        })()}
        </div>

        {currentDept && (
          <ScheduleHistoryModal
            isOpen={isHistoryModalOpen}
            onClose={() => setIsHistoryModalOpen(false)}
            currentDate={date}
            currentDept={currentDept}
            deviations={deviations}
            isExplicitSnapshot={baselineInfo.isExplicitSnapshot}
            snapshotInfo={baselineInfo.snapshotInfo}
            onSaveSnapshot={onSaveScheduleSnapshot ? async () => {
              setIsSavingSnapshot(true);
              try {
                await onSaveScheduleSnapshot(currentDept.id, date);
                const deptAppts = appointments.filter(a => a.deptId === currentDept.id && a.date === date);
                setSessionBaseline(currentDept.id, date, deptAppts);
              } finally {
                setIsSavingSnapshot(false);
              }
            } : undefined}
            isSavingSnapshot={isSavingSnapshot}
            onUndoChange={onUndoAppointmentChange}
          />
        )}

        {currentDept && (
          <HisProcedureAuditModal
            isOpen={isHisAuditModalOpen}
            onClose={() => setIsHisAuditModalOpen(false)}
            currentDept={currentDept}
            currentDate={date}
            onChangeDate={onChangeDate}
            appointments={allAppointments || appointments}
            patients={patients}
            staff={staff}
            procedures={procedures}
          />
        )}

        {showHisExtensionGuide && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/45 p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Link2 size={18} className="text-sky-600" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Cấu trúc dữ liệu bắn sang Chrome Extension</h3>
                    <p className="text-xs text-slate-500">Sự kiện <span className="font-mono text-slate-700">MEDFLOW_SYNC_TIMELINE_PROCEDURES</span></p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHisExtensionGuide(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700">
                <div className="space-y-1.5 leading-relaxed">
                  <p>
                    Khi bấm <strong>Đồng bộ HIS</strong>, MedFlow tự động đóng gói toàn bộ thủ thuật của <strong>{currentDept?.name}</strong> theo ngày đang xem (<strong>{formatDateVi(date)}</strong>) và phát qua <span className="font-mono bg-slate-100 px-1 py-0.5 rounded">window.postMessage</span> lẫn <span className="font-mono bg-slate-100 px-1 py-0.5 rounded">CustomEvent("medflow-sync-timeline-procedures")</span>.
                  </p>
                  <p>
                    Mỗi phần tử trong <span className="font-mono bg-slate-100 px-1 py-0.5 rounded">payload.procedures[]</span> đều kèm sẵn <strong>ngày thực hiện</strong> (<span className="font-mono">executionDate</span> / <span className="font-mono">executionDateDisplay</span>) và <strong>loại thủ thuật</strong> (<span className="font-mono">procedureCategory</span>: <span className="font-mono">"Hành chính"</span>, <span className="font-mono">"Lâm sàng"</span>, <span className="font-mono">"Cận lâm sàng"</span>, <span className="font-mono">"Khác"</span>; cùng cờ <span className="font-mono">isAdministrative</span> / <span className="font-mono">isClinical</span>).
                  </p>
                  {onOpenExtensionApi && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowHisExtensionGuide(false);
                          onOpenExtensionApi();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <Link2 size={13} />
                        <span>Mở REST API &amp; Tạo API Key cho Extension</span>
                      </button>
                    </div>
                  )}
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="font-bold text-slate-800">Đoạn mã mẫu gắn vào Content Script Extension</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard?.writeText(TIMELINE_EXTENSION_SNIPPET);
                          setCopiedExtensionSnippet(true);
                          setTimeout(() => setCopiedExtensionSnippet(false), 2000);
                        } catch (e) {}
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-sky-300 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      {copiedExtensionSnippet ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      <span>{copiedExtensionSnippet ? 'Đã copy' : 'Copy mã'}</span>
                    </button>
                  </div>
                  <pre className="p-3.5 bg-slate-900 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto">{TIMELINE_EXTENSION_SNIPPET}</pre>
                </div>
              </div>
            </div>
          </div>
        )}

        {deviationsSyncModalPayload && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/45 p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[88vh]">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Link2 size={18} className="text-indigo-600 shrink-0" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Thay đổi thủ thuật ngày {deviationsSyncModalPayload.executionDateDisplay} — {deviationsSyncModalPayload.deptName}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
                      <span>Tổng: <strong className="text-slate-800">{deviationsSyncModalPayload.totalChanges}</strong> thay đổi</span>
                      <span aria-hidden="true">·</span>
                      <span>Thêm mới: <strong className="text-emerald-700">{deviationsSyncModalPayload.summaryByChangeType.NEW}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>Chỉnh sửa: <strong className="text-amber-700">{deviationsSyncModalPayload.summaryByChangeType.MODIFIED}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>Đã xóa: <strong className="text-rose-700">{deviationsSyncModalPayload.summaryByChangeType.DELETED}</strong></span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeviationsSyncModalPayload(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className={`px-5 py-2.5 border-b text-xs flex items-center justify-between gap-3 flex-wrap ${
                deviationsSyncStatus?.status === 'done'
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                  : deviationsSyncStatus?.status === 'error'
                    ? 'bg-rose-50/80 border-rose-200 text-rose-800'
                    : 'bg-indigo-50/60 border-indigo-200/80 text-slate-700'
              }`}>
                <div className="flex items-center gap-2 flex-wrap tabular-nums">
                  {deviationsSyncStatus?.status === 'ack' || deviationsSyncStatus?.status === 'progress' ? (
                    <Loader2 size={14} className="animate-spin text-indigo-600 shrink-0" />
                  ) : deviationsSyncStatus?.status === 'done' ? (
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  ) : deviationsSyncStatus?.status === 'error' ? (
                    <AlertTriangle size={14} className="text-rose-600 shrink-0" />
                  ) : (
                    <Link2 size={14} className="text-indigo-600 shrink-0" />
                  )}
                  <span className="font-semibold">
                    {deviationsSyncStatus?.message ||
                      `Đã bắn ${deviationsSyncModalPayload.totalChanges} thay đổi thủ thuật (kèm ngày thực hiện & loại thủ thuật) sang Extension`}
                  </span>
                  {typeof deviationsSyncStatus?.percent === 'number' && deviationsSyncStatus.status === 'progress' && (
                    <span className="font-bold text-indigo-700">{deviationsSyncStatus.percent}%</span>
                  )}
                  {deviationsSyncStatus?.timedOut && (
                    <span className="text-amber-700 font-medium">· Chưa thấy Extension phản hồi ACK</span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSyncDeviationsToExtension}
                    className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw size={12} />
                    <span>Gửi lại sang Extension</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeviationsSnippet(prev => !prev)}
                    className="flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] font-bold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Code2 size={13} />
                    <span>{showDeviationsSnippet ? 'Ẩn mã Extension' : 'Mã Extension'}</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {showDeviationsSnippet && (
                  <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        Lắng nghe sự kiện <span className="font-mono text-indigo-700">MEDFLOW_SYNC_TIMELINE_DEVIATIONS</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard?.writeText(DEVIATIONS_EXTENSION_SNIPPET);
                            setCopiedDeviationsSnippet(true);
                            setTimeout(() => setCopiedDeviationsSnippet(false), 2000);
                          } catch (e) {}
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer"
                      >
                        {copiedDeviationsSnippet ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                        <span>{copiedDeviationsSnippet ? 'Đã copy' : 'Copy mã'}</span>
                      </button>
                    </div>
                    <pre className="p-3.5 bg-slate-900 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto">{DEVIATIONS_EXTENSION_SNIPPET}</pre>
                  </div>
                )}

                {deviationsSyncModalPayload.changes.length === 0 ? (
                  <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
                    <CheckCircle2 size={28} className="text-emerald-600 mx-auto mb-2" />
                    <p className="text-sm font-bold text-slate-800">Chưa có thay đổi thủ thuật nào so với mốc chuẩn</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Gói dữ liệu rỗng (0 thay đổi) vẫn đã được bắn sang Extension để đồng bộ trạng thái.
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                          <th className="py-2.5 px-3 w-24">Phân loại</th>
                          <th className="py-2.5 px-3">Bệnh nhân</th>
                          <th className="py-2.5 px-3">Thủ thuật & Loại</th>
                          <th className="py-2.5 px-3">Ngày & Giờ mới / cũ</th>
                          <th className="py-2.5 px-3">Chi tiết thay đổi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {deviationsSyncModalPayload.changes.map(item => {
                          const ref = item.current || item.previous;
                          const changeLabel =
                            item.changeType === 'NEW'
                              ? 'Thêm mới'
                              : item.changeType === 'DELETED'
                                ? 'Đã xóa'
                                : 'Chỉnh sửa';
                          const changeColor =
                            item.changeType === 'NEW'
                              ? 'text-emerald-700'
                              : item.changeType === 'DELETED'
                                ? 'text-rose-700'
                                : 'text-amber-700';

                          return (
                            <tr key={`${item.changeType}_${item.appointmentId}`} className="hover:bg-slate-50/80">
                              <td className={`py-2.5 px-3 font-bold align-top whitespace-nowrap ${changeColor}`}>
                                {changeLabel}
                              </td>
                              <td className="py-2.5 px-3 align-top">
                                <div className="font-bold text-slate-900">{item.patientName}</div>
                                {item.patientCode && (
                                  <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                                    {item.patientCode}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 align-top">
                                <div className="font-semibold text-slate-900">{item.procedureName}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  Loại: <span className={item.isAdministrative ? 'text-amber-700 font-semibold' : 'text-sky-700 font-semibold'}>{item.procedureCategory}</span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 align-top font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                                <div>{item.executionDateDisplay}</div>
                                {ref && (
                                  <div className="text-slate-600 mt-0.5">
                                    {ref.startTime}–{ref.endTime}
                                    {ref.machineCode ? ` · ${ref.machineCode}` : ''}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 align-top text-slate-700 leading-relaxed">
                                {item.changeDetails}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="flex-1 overflow-auto relative scrollbar-thin scrollbar-thumb-slate-300">
        <div className="min-w-max pb-10">
          <div className="flex border-b border-slate-200 sticky top-0 bg-slate-50 z-40 h-12 shadow-sm">
            <div className="w-72 px-6 flex items-center font-bold text-slate-500 bg-slate-50 border-r border-slate-200 sticky left-0 z-50 text-xs uppercase tracking-wider">
               {viewMode === 'STAFF' && 'Nhân sự'}
               {viewMode === 'PROCEDURE' && 'Lịch trình'}
               {viewMode === 'PATIENT' && 'Bệnh nhân'}
            </div>
            <div className="relative h-full" style={{ width: timelineWidth }}>
              {renderTimeRuler(true)}
            </div>
          </div>

          {rows.map((row) => (
            <div key={row.id} className="flex border-b border-slate-100 hover:bg-slate-50/50 transition-all group min-h-[90px]">
              <div className="w-72 p-4 border-r border-slate-200 bg-white sticky left-0 z-10 flex items-center gap-4 group-hover:bg-slate-50/80 shadow-[2px_0_10px_-5px_rgba(0,0,0,0.05)]">
                <div className={`w-1.5 h-10 rounded-full shrink-0 ${row.color}`}></div>
                <div className="overflow-hidden">
                  <div className="text-sm font-bold text-slate-800 truncate" title={row.title}>{row.title}</div>
                  <div className="flex items-center gap-1 text-xs text-slate-500 truncate mt-0.5">
                    {row.icon}
                    {row.subtitle}
                  </div>
                </div>
              </div>

              <div className="relative h-auto min-h-[90px] cursor-crosshair" style={{ width: timelineWidth }} onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX - rect.left + e.currentTarget.scrollLeft;
                  const minutesFromStart = x / pixelsPerMinute;
                  const clickedMinutes = startHour * 60 + minutesFromStart;
                  const roundedMinutes = Math.floor(clickedMinutes / 15) * 15;
                  const hours = Math.floor(roundedMinutes / 60);
                  const minutes = roundedMinutes % 60;
                  const timeString = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
                  onEmptySlotClick(row.id, timeString, viewMode);
                }}>
                {renderTimeRuler(false)}
                {filteredAppointments.filter(a => {
                    if (viewMode === 'STAFF') return a.staffId === row.originalId || a.assistant1Id === row.originalId || a.assistant2Id === row.originalId;
                    if (viewMode === 'PROCEDURE') return a.procedureId === row.originalId;
                    if (viewMode === 'PATIENT') return a.patientId === row.originalId;
                    return false;
                }).map(appt => {
                    const startMin = timeStringToMinutes(appt.startTime);
                    const endMin = timeStringToMinutes(appt.endTime);
                    const procedure = procedures.find(p => p.id === appt.procedureId);

                    let blockStartMin = startMin;
                    let blockEndMin = endMin;
                    
                    if (viewMode === 'PROCEDURE') {
                        if (row.role === 'MAIN') {
                           if (!appt.staffId) return null;
                           const sOffset = (appt.mainBusyStart !== undefined && appt.mainBusyStart !== null) ? appt.mainBusyStart : (procedure?.mainBusyStart ?? 0);
                           const eOffset = (appt.mainBusyEnd !== undefined && appt.mainBusyEnd !== null) ? appt.mainBusyEnd : (procedure?.mainBusyEnd ?? procedure?.busyMinutes ?? procedure?.durationMinutes ?? 0);
                           blockStartMin = startMin + sOffset;
                           blockEndMin = startMin + eOffset;
                        } else if (row.role === 'ASST1') {
                           if (!appt.assistant1Id) return null;
                           const sOffset = (appt.asst1BusyStart !== undefined && appt.asst1BusyStart !== null) ? appt.asst1BusyStart : (procedure?.asst1BusyStart ?? 0);
                           const eOffset = (appt.asst1BusyEnd !== undefined && appt.asst1BusyEnd !== null) ? appt.asst1BusyEnd : (procedure?.asst1BusyEnd ?? procedure?.assistant1BusyMinutes ?? 0);
                           blockStartMin = startMin + sOffset;
                           blockEndMin = startMin + eOffset;
                        } else if (row.role === 'ASST2') {
                           if (!appt.assistant2Id) return null;
                           const sOffset = (appt.asst2BusyStart !== undefined && appt.asst2BusyStart !== null) ? appt.asst2BusyStart : (procedure?.asst2BusyStart ?? 0);
                           const eOffset = (appt.asst2BusyEnd !== undefined && appt.asst2BusyEnd !== null) ? appt.asst2BusyEnd : (procedure?.asst2BusyEnd ?? procedure?.assistant2BusyMinutes ?? 0);
                           blockStartMin = startMin + sOffset;
                           blockEndMin = startMin + eOffset;
                        }
                    } else if (viewMode === 'STAFF') {
                        if (appt.staffId === row.originalId) {
                           const sOffset = (appt.mainBusyStart !== undefined && appt.mainBusyStart !== null) ? appt.mainBusyStart : (procedure?.mainBusyStart ?? 0);
                           const eOffset = (appt.mainBusyEnd !== undefined && appt.mainBusyEnd !== null) ? appt.mainBusyEnd : (procedure?.mainBusyEnd ?? procedure?.busyMinutes ?? procedure?.durationMinutes ?? 0);
                           blockStartMin = startMin + sOffset;
                           blockEndMin = startMin + eOffset;
                        } else if (appt.assistant1Id === row.originalId) {
                           const sOffset = (appt.asst1BusyStart !== undefined && appt.asst1BusyStart !== null) ? appt.asst1BusyStart : (procedure?.asst1BusyStart ?? 0);
                           const eOffset = (appt.asst1BusyEnd !== undefined && appt.asst1BusyEnd !== null) ? appt.asst1BusyEnd : (procedure?.asst1BusyEnd ?? procedure?.assistant1BusyMinutes ?? 0);
                           blockStartMin = startMin + sOffset;
                           blockEndMin = startMin + eOffset;
                        } else if (appt.assistant2Id === row.originalId) {
                           const sOffset = (appt.asst2BusyStart !== undefined && appt.asst2BusyStart !== null) ? appt.asst2BusyStart : (procedure?.asst2BusyStart ?? 0);
                           const eOffset = (appt.asst2BusyEnd !== undefined && appt.asst2BusyEnd !== null) ? appt.asst2BusyEnd : (procedure?.asst2BusyEnd ?? procedure?.assistant2BusyMinutes ?? 0);
                           blockStartMin = startMin + sOffset;
                           blockEndMin = startMin + eOffset;
                        }
                    }

                    if (blockEndMin <= blockStartMin) blockEndMin = blockStartMin + 5;

                    const width = minutesToPixels(blockEndMin - blockStartMin, pixelsPerMinute);
                    const left = minutesToPixels(blockStartMin, pixelsPerMinute);
                    const patient = patients.find(p => p.id === appt.patientId);
                    const staffMember = staff.find(s => s.id === appt.staffId);
                    const devItem = deviations.find(d => d.id === appt.id);
                    const isDeleted = !!appt.isDeleted || devItem?.type === 'DELETED';
                    const isOutside = !isDeleted && !isInsideOfficeHours(startMin, endMin);
                    const dynamicConflicts = !isDeleted ? (allDynamicConflicts.get(appt.id) || []) : [];
                    const hasConflict = dynamicConflicts.some(c => c.level === 1);

                    const displayWidth = Math.max(width, 100);

                    return (
                      <React.Fragment key={appt.id}>
                        {!isDeleted && procedure?.restMinutes && (!row.role || row.role === 'ALL') ? (
                          <div 
                            className="absolute top-4 bottom-4 rounded-r-lg border-y border-r border-slate-200 bg-slate-200/50 flex items-center overflow-hidden z-10 pointer-events-none"
                            style={{ left: minutesToPixels(endMin, pixelsPerMinute), width: minutesToPixels(procedure.restMinutes, pixelsPerMinute) + 4 }}
                          >
                             <div className="px-2 pl-3 text-[9px] font-bold text-slate-500 whitespace-nowrap truncate">Nghỉ {procedure.restMinutes}p</div>
                          </div>
                        ) : null}
                        <div onClick={(e) => { e.stopPropagation(); if (!isDeleted) onAppointmentClick(appt); }} className={`absolute top-3 bottom-3 rounded-lg border px-3 py-2 transition-all z-20 flex flex-col justify-between overflow-hidden ${
                          isDeleted
                            ? 'bg-slate-200/50 text-slate-500 border-dashed border-2 border-slate-400 opacity-40 shadow-none cursor-default hover:opacity-75'
                            : `cursor-pointer hover:shadow-lg hover:z-50 hover:scale-[1.02] ${getStatusColor(hasConflict ? AppointmentStatus.CONFLICT : appt.status, isOutside, procedure?.isIndependent, !currentDept || appt.deptId === currentDept.id)}`
                        }`} style={{ left, width: displayWidth }}>
                         <div className={`font-bold text-xs truncate flex items-center gap-1.5 ${hasConflict || isOutside ? 'text-white' : 'text-slate-900'}`}>
                            {patient?.insuranceLevel && (
                              <div className={`shrink-0 w-2.5 h-3.5 rounded-[2px] border shadow-sm ${
                                patient.insuranceLevel === '0%' ? 'bg-rose-500 border-rose-600' :
                                patient.insuranceLevel === '80%' ? 'bg-orange-500 border-orange-600' :
                                patient.insuranceLevel === '95%' ? 'bg-lime-400 border-lime-500' :
                                'bg-emerald-500 border-emerald-600'
                              }`} title={`BHYT: ${patient.insuranceLevel}`} />
                            )}
                            {viewMode !== 'PATIENT' ? (patient?.name || 'Không yêu cầu BN') : staffMember?.name}
                            {patient?.note && (
                              <div className="group/note relative">
                                <Plus size={10} className="text-amber-500 bg-amber-50 rounded-full border border-amber-200 cursor-help shrink-0" />
                                <div className="absolute left-full ml-1 top-0 hidden group-hover/note:block z-[100] w-48 p-2 bg-slate-800 text-white text-[10px] font-medium rounded-lg shadow-xl backdrop-blur-sm bg-opacity-90 leading-normal normal-case tracking-normal">
                                  {patient.note}
                                </div>
                              </div>
                            )}
                            {viewMode === 'STAFF' && appt.assistant1Id === row.originalId && <span className="ml-1 text-[9px] bg-white/30 px-1 rounded">Phụ 1</span>}
                            {viewMode === 'STAFF' && appt.assistant2Id === row.originalId && <span className="ml-1 text-[9px] bg-white/30 px-1 rounded">Phụ 2</span>}
                         </div>
                         <div className={`text-[10px] font-medium truncate flex items-center gap-1 ${hasConflict || isOutside ? 'text-white/80' : 'text-slate-500'}`}>
                            <Zap size={10} />{viewMode !== 'PROCEDURE' ? (procedure?.name || 'Lịch trình đã xóa') : staffMember?.name}
                            {viewMode !== 'STAFF' && (appt.assistant1Id || appt.assistant2Id) && row.role === 'ALL' && (
                                <span className="ml-1 text-[9px] opacity-70">
                                    (Phụ: {[
                                        staff.find(s => s.id === appt.assistant1Id)?.name,
                                        staff.find(s => s.id === appt.assistant2Id)?.name
                                    ].filter(Boolean).join(', ')})
                                </span>
                            )}
                         </div>
                         <div className="absolute top-2 right-2 text-[9px] font-mono font-bold opacity-50 bg-slate-100 px-1 rounded text-slate-800">{minutesToTimeString(blockStartMin)} - {minutesToTimeString(blockEndMin)}</div>
                      </div>
                      </React.Fragment>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {currentDept && (
        <ScheduleHistoryModal
          isOpen={isHistoryModalOpen}
          onClose={() => setIsHistoryModalOpen(false)}
          currentDate={date}
          currentDept={currentDept}
          deviations={deviations}
          isExplicitSnapshot={baselineInfo.isExplicitSnapshot}
          snapshotInfo={baselineInfo.snapshotInfo}
          onSaveSnapshot={onSaveScheduleSnapshot ? async () => {
            setIsSavingSnapshot(true);
            try {
              await onSaveScheduleSnapshot(currentDept.id, date);
              const deptAppts = appointments.filter(a => a.deptId === currentDept.id && a.date === date);
              setSessionBaseline(currentDept.id, date, deptAppts);
            } finally {
              setIsSavingSnapshot(false);
            }
          } : undefined}
          isSavingSnapshot={isSavingSnapshot}
          onUndoChange={onUndoAppointmentChange}
        />
      )}
    </div>
  );
};
