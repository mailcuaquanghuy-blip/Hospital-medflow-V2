
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Staff, Patient, Procedure, Appointment, AppointmentStatus, Department, DepartmentType, AttendanceRecord, AttendanceStatus, ConflictDetail, MachineShift, PatientStatus, BedType, InsuranceLevel, ProcedureCategory, PROCEDURE_CATEGORIES, UserAccount, UserRole } from '../types';
import { Button } from './Button';

import { checkConflict, addMinutesToTime, calculateAge, findAvailableSlot, timeStringToMinutes, minutesToTimeString, getAvailableTimeBlocks, getRoleLabel, getRoleShortLabel, formatDate, getAbbreviation, getLocalDateString, getLocalTimeMinutes, getPatientDischargeTag, isStaffResignedOnDate, isTimeOnlySupportProcedure, isLabProcedure } from '../utils/timeUtils';
// Fix: Added LogOut to lucide-react imports
import { AlertTriangle, Calendar, User, Activity, Search, UserPlus, Zap, Bed, Clock, Info, CheckCircle2, Monitor, Building2, Stethoscope, LogOut, ChevronDown, Plus, Trash2, X, Edit2, Shield, StickyNote, Check, Link2 } from 'lucide-react';
import { DEPARTMENTS } from '../constants';
import { TimeInput } from './TimeInput';
import { DateInput } from './DateInput';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (apptData: Partial<Appointment>, isRecurring: boolean) => void;
  onAddPatient: (patient: Patient) => void;
  staff: Staff[];
  patients: Patient[];
  procedures: Procedure[];
  appointments: Appointment[];
  attendanceRecords: AttendanceRecord[];
  machineShifts: MachineShift[];
  currentDept: Department;
  initialData?: Partial<Appointment>;
  currentUser?: UserAccount;
  canEdit?: boolean;
  onAddShift: (shift: Omit<MachineShift, 'id'>) => void;
  onUpdateShift: (id: string, shift: Partial<MachineShift>, updateLinkedAppointments: boolean) => void;
  onDeleteShift: (id: string) => void;
  onDelete?: (apptId: string) => void;
}

const getDiscreteStartTimes = (
  blocks: { start: string; end: string }[],
  duration: number,
  currentTime?: string,
  isCurrentTimeValid?: boolean
): string[] => {
  const list: string[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const startMin = timeStringToMinutes(block.start);
    const endMin = timeStringToMinutes(block.end);
    const maxStartMin = endMin - duration;
    if (maxStartMin < startMin) continue;

    // Suggest clean round times (:00 and :30) that fit inside the available block
    let hasRoundSlot = false;
    for (let slotMin = Math.ceil(startMin / 30) * 30; slotMin <= maxStartMin; slotMin += 30) {
      const slotStr = minutesToTimeString(slotMin);
      if (!seen.has(slotStr)) {
        list.push(slotStr);
        seen.add(slotStr);
        hasRoundSlot = true;
      }
    }

    // Fallback: If no round slot fits in this free block, use the block start so the window is not lost
    if (!hasRoundSlot && startMin <= maxStartMin) {
      const exactStartStr = minutesToTimeString(startMin);
      if (!seen.has(exactStartStr)) {
        list.push(exactStartStr);
        seen.add(exactStartStr);
      }
    }

    // If currentTime fits within this block, ensure it is added!
    if (currentTime) {
      const curMin = timeStringToMinutes(currentTime);
      if (curMin >= startMin && curMin <= maxStartMin) {
        if (!seen.has(currentTime)) {
          list.push(currentTime);
          seen.add(currentTime);
        }
      }
    }
  }

  // If currentTime is valid and has no conflict, ensure it is included even if block parsing differed slightly
  if (currentTime && isCurrentTimeValid && !seen.has(currentTime)) {
    list.push(currentTime);
    seen.add(currentTime);
  }

  return list.sort((a, b) => timeStringToMinutes(a) - timeStringToMinutes(b));
};

export const BookingModal: React.FC<BookingModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onAddPatient,
  staff,
  patients,
  procedures,
  appointments,
  attendanceRecords,
  machineShifts,
  currentDept,
  initialData,
  currentUser,
  canEdit,
  onAddShift,
  onUpdateShift,
  onDeleteShift,
  onDelete
}) => {
  const hasEditPermission = canEdit !== undefined 
    ? canEdit 
    : (currentUser ? (currentUser.role === UserRole.ADMIN || (currentUser.editableDeptIds && currentUser.editableDeptIds.includes(currentDept.id))) : true);

  const [formData, setFormData] = useState<Partial<Appointment>>(() => {
    const patId = initialData?.patientId;
    const pat = patId ? patients.find(p => p.id === patId) : undefined;
    const apptDate = initialData?.date || new Date().toISOString().split('T')[0];
    
    let defaultStart = '07:30';
    if (pat?.admissionDate) {
      const admDate = getLocalDateString(pat.admissionDate);
      if (apptDate === admDate) {
        const admMin = getLocalTimeMinutes(pat.admissionDate);
        if (admMin !== null && admMin > 450) {
          defaultStart = minutesToTimeString(admMin);
        }
      }
    }

    const isNew = !initialData?.id;
    const initProcId = initialData?.procedureId;
    const matchedProc = initProcId ? procedures.find(p => p.id === initProcId) : undefined;
    const defaultOpt = matchedProc ? (matchedProc.durationOptions?.find(o => o.isDefault && !o.isDeleted) || matchedProc.durationOptions?.find(o => !o.isDeleted) || matchedProc.durationOptions?.[0]) : undefined;
    const dur = defaultOpt ? defaultOpt.durationMinutes : (matchedProc?.durationMinutes || 25);
    const startTime = initialData?.startTime || defaultStart;
    const endTime = initialData?.endTime || addMinutesToTime(startTime, dur);

    if (isNew && matchedProc) {
      return {
        date: apptDate,
        startTime,
        endTime,
        status: AppointmentStatus.PENDING,
        assignedMachineId: '',
        selectedDurationOptionId: defaultOpt ? defaultOpt.id : 'default',
        mainBusyStart: defaultOpt ? (defaultOpt.mainBusyStart ?? 0) : (matchedProc.mainBusyStart ?? 0),
        mainBusyEnd: defaultOpt ? (defaultOpt.mainBusyEnd ?? defaultOpt.durationMinutes) : (matchedProc.mainBusyEnd ?? matchedProc.busyMinutes ?? dur),
        asst1BusyStart: defaultOpt ? (defaultOpt.asst1BusyStart ?? 0) : (matchedProc.asst1BusyStart ?? 0),
        asst1BusyEnd: defaultOpt ? (defaultOpt.asst1BusyEnd ?? 0) : (matchedProc.asst1BusyEnd ?? matchedProc.assistant1BusyMinutes ?? 0),
        asst2BusyStart: defaultOpt ? (defaultOpt.asst2BusyStart ?? 0) : (matchedProc.asst2BusyStart ?? 0),
        asst2BusyEnd: defaultOpt ? (defaultOpt.asst2BusyEnd ?? 0) : (matchedProc.asst2BusyEnd ?? matchedProc.assistant2BusyMinutes ?? 0),
        restMinutes: defaultOpt ? (defaultOpt.restMinutes ?? 0) : (matchedProc.restMinutes ?? 0),
        allowSameAssistant: defaultOpt ? (defaultOpt.allowSameAssistant ?? false) : (matchedProc.allowSameAssistant ?? false),
        deptId: currentDept.id,
        ...initialData,
      };
    }
    
    return {
      date: apptDate,
      startTime,
      endTime,
      status: AppointmentStatus.PENDING,
      assignedMachineId: '',
      deptId: currentDept.id,
      ...initialData,
    };
  });
  
  const [conflictData, setConflictData] = useState<{
    hasConflict: boolean;
    conflictDetails: ConflictDetail[];
    assignedMachineId?: string;
    isOvertime: boolean;
    isOutsideOfficeHours: boolean;
  }>({ hasConflict: false, conflictDetails: [], isOvertime: false, isOutsideOfficeHours: false });

  const [isAddingNewPatient, setIsAddingNewPatient] = useState(false);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [isCreatingShift, setIsCreatingShift] = useState(false);
  const [newShiftData, setNewShiftData] = useState<Partial<MachineShift>>({
    startTime: '07:30',
    endTime: '08:00',
    machineId: '',
    staffId: '',
    assistant1Id: '',
    assistant2Id: '',
  });
  const [newPatientData, setNewPatientData] = useState({ 
    code: '',
    name: '', 
    dob: '', 
    bedNumber: '', 
    roomNumber: '', 
    bedType: 'Nội trú' as BedType,
    insuranceLevel: '100%' as InsuranceLevel,
    note: ''
  });
  const [isProcDropdownOpen, setIsProcDropdownOpen] = useState(false);
  const procDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (procDropdownRef.current && !procDropdownRef.current.contains(event.target as Node)) {
        setIsProcDropdownOpen(false);
      }
    };
    if (isProcDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isProcDropdownOpen]);

  const [procSearchTerm, setProcSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProcedureCategory>(() => {
    if (initialData?.procedureId) {
      const proc = procedures.find(p => p.id === initialData.procedureId);
      return proc?.category || 'Lâm sàng';
    }
    return 'Lâm sàng';
  });

  const currentProc = useMemo(() => procedures.find(p => p.id === formData.procedureId), [formData.procedureId, procedures]);

  // Sync category when procedure changes from initialData
  useEffect(() => {
    if (formData.procedureId) {
      const proc = procedures.find(p => p.id === formData.procedureId);
      if (proc?.category) {
        setSelectedCategory(proc.category);
      }
    }
  }, [formData.procedureId, procedures]);
  
  const isMachineShiftRequired = useMemo(() => {
    return currentProc?.requireMachine && (currentProc.machineCapacity || 1) > 1;
  }, [currentProc]);

  const availableShifts = useMemo(() => {
    if (!isMachineShiftRequired || !formData.date || !currentProc) return [];
    return machineShifts
      .filter(s => s.procedureId === currentProc.id && s.date === formData.date)
      .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  }, [isMachineShiftRequired, formData.date, currentProc, machineShifts]);

  const shiftsByMachine = useMemo(() => {
    const groups: Record<string, MachineShift[]> = {};
    availableShifts.forEach(s => {
      if (!groups[s.machineId]) groups[s.machineId] = [];
      groups[s.machineId].push(s);
    });
    return groups;
  }, [availableShifts]);

  const selectedPatient = useMemo(() => patients.find(p => p.id === formData.patientId), [formData.patientId, patients]);
  const patientDept = useMemo(() => DEPARTMENTS.find(d => d.id === selectedPatient?.admittedByDeptId), [selectedPatient]);

  // Kiểm tra ngày ra viện
  const isAfterDischarge = useMemo(() => {
    if (selectedPatient?.dischargeDate && formData.date) {
      const dischargeStr = selectedPatient.dischargeDate.split('T')[0];
      return formData.date > dischargeStr;
    }
    return false;
  }, [selectedPatient, formData.date]);

  // Kiểm tra thời gian vào viện
  const isBeforeAdmission = useMemo(() => {
    if (selectedPatient?.admissionDate && formData.date) {
      const admissionDateStr = getLocalDateString(selectedPatient.admissionDate);
      if (formData.date < admissionDateStr) return true;
      if (formData.date === admissionDateStr && formData.startTime) {
        const admissionMin = getLocalTimeMinutes(selectedPatient.admissionDate);
        const startMin = timeStringToMinutes(formData.startTime);
        return admissionMin !== null && startMin < admissionMin;
      }
    }
    return false;
  }, [selectedPatient, formData.date, formData.startTime]);

  const eligibleStaff = useMemo(() => {
    let deptStaff = staff.filter(s => {
      if (s.deptId !== currentDept.id) return false;
      if (formData.date && isStaffResignedOnDate(s, formData.date)) {
        // Nếu đã nghỉ việc, chỉ giữ lại nếu nhân sự này đang là người được gán của lịch trình hiện tại (để hiển thị nếu xem lại lịch cũ)
        if (s.id !== formData.staffId) return false;
      }
      return true;
    });

    if (formData.date) {
      const isHoliday = attendanceRecords.some(r => (r.staffId === `holiday_dept_${currentDept.id}` || r.staffId === `holiday_${currentDept.id}`) && r.date === formData.date && r.status === AttendanceStatus.OFF_FULL);

      if (isHoliday) {
        deptStaff = deptStaff.filter(s => 
          attendanceRecords.some(r => r.staffId === s.id && r.date === formData.date && r.status === AttendanceStatus.DUTY)
        );
      } else {
        deptStaff = deptStaff.filter(s => 
          !attendanceRecords.some(r => r.staffId === s.id && r.date === formData.date && r.status === AttendanceStatus.OFF_FULL)
        );
      }
    }
    if (!formData.procedureId) return deptStaff;
    const filtered = deptStaff.filter(s => s.mainCapabilityIds?.includes(formData.procedureId!));
    return filtered;
  }, [staff, currentDept.id, formData.procedureId, formData.date, formData.staffId, attendanceRecords]);

  const eligibleAssistants = useMemo(() => {
    let deptStaff = staff.filter(s => {
      if (s.deptId !== currentDept.id) return false;
      if (formData.date && isStaffResignedOnDate(s, formData.date)) {
        if (s.id !== formData.assistant1Id && s.id !== formData.assistant2Id) return false;
      }
      return true;
    });

    if (formData.date) {
      const isHoliday = attendanceRecords.some(r => (r.staffId === `holiday_dept_${currentDept.id}` || r.staffId === `holiday_${currentDept.id}`) && r.date === formData.date && r.status === AttendanceStatus.OFF_FULL);

      if (isHoliday) {
        deptStaff = deptStaff.filter(s => 
          attendanceRecords.some(r => r.staffId === s.id && r.date === formData.date && r.status === AttendanceStatus.DUTY)
        );
      } else {
        deptStaff = deptStaff.filter(s => 
          !attendanceRecords.some(r => r.staffId === s.id && r.date === formData.date && r.status === AttendanceStatus.OFF_FULL)
        );
      }
    }
    if (!formData.procedureId) return deptStaff;
    const filtered = deptStaff.filter(s => s.assistantCapabilityIds?.includes(formData.procedureId!));
    return filtered;
  }, [staff, currentDept.id, formData.procedureId, formData.date, formData.assistant1Id, formData.assistant2Id, attendanceRecords]);

  const allDeptMachines = useMemo(() => {
    const machines = new Set<string>();
    procedures.filter(p => p.deptId === currentDept.id).forEach(p => {
      p.availableMachines?.forEach(m => machines.add(m));
    });
    return Array.from(machines).sort();
  }, [procedures, currentDept.id]);

  const availableMachines = useMemo(() => {
    if (!currentProc?.availableMachines) return [];
    
    return currentProc.availableMachines.map(mCode => {
      let isFull = false;
      const isSuggested = conflictData.assignedMachineId === mCode;

      if (formData.startTime && formData.endTime && formData.date) {
        const startMin = timeStringToMinutes(formData.startTime);
        const endMin = timeStringToMinutes(formData.endTime);
        const capacity = currentProc.machineCapacity || 1;

        const machineApps = appointments.filter(appt => 
          appt.date === formData.date && 
          appt.id !== formData.id && 
          appt.assignedMachineId === mCode
        );

        const overlappingCount = machineApps.filter(appt => {
          const apptStart = timeStringToMinutes(appt.startTime);
          const apptEnd = timeStringToMinutes(appt.endTime);
          return Math.max(startMin, apptStart) < Math.min(endMin, apptEnd);
        }).length;

        isFull = overlappingCount >= capacity;
      }

      return { code: mCode, isFull, isSuggested };
    });
  }, [currentProc, formData.startTime, formData.endTime, formData.date, appointments, formData.id, conflictData.assignedMachineId]);

  const filteredProcedures = useMemo(() => {
    let procs = procedures.filter(p => p.deptId === currentDept.id);

    if (currentDept.type === DepartmentType.SUPPORT && selectedPatient) {
      const referral = selectedPatient.referrals?.find(r => {
        const s = (r.specialty || '').toLowerCase();
        const dId = currentDept.id.toLowerCase();
        const dName = currentDept.name.toLowerCase();
        const isMatch = s === dId || s === dName || dName.includes(s) || s.includes(dName) ||
                       (s.includes('phcn') && dId.includes('phcn')) ||
                       (s.includes('cdha') && dId.includes('cdha')) ||
                       (s.includes('xetnghiem') && dId.includes('xetnghiem')) ||
                       (s.includes('duoc') && dId.includes('duoc')) ||
                       (dId === 'dept_phcn' && s === 'dept_phcn') ||
                       (dId === 'dept_cdha' && s === 'dept_cdha') ||
                       (dId === 'dept_xetnghiem' && s === 'dept_xetnghiem');
        return isMatch && r.status !== 'FINISHED';
      });

      if (!referral) {
        procs = [];
      } else if (currentDept.id === 'dept_cdha' || currentDept.id === 'dept_xetnghiem') {
        const allowedIds = referral.procedureIds || [];
        procs = procs.filter(p => allowedIds.includes(p.id) && p.deptId === currentDept.id);
        
        // Exclude procedures that already have a non-cancelled appointment for this patient on this date
        procs = procs.filter(p => {
          if (formData.procedureId === p.id) return true;
          
          const hasExisting = appointments.some(appt => 
            appt.patientId === selectedPatient.id && 
            appt.procedureId === p.id && 
            appt.date === formData.date &&
            appt.id !== formData.id
          );
          return !hasExisting;
        });
      }
    }

    // Sort procedures: current department first, then others
    return procs.sort((a, b) => {
      const aIsCurrent = a.deptId === currentDept.id;
      const bIsCurrent = b.deptId === currentDept.id;
      
      if (aIsCurrent && !bIsCurrent) return -1;
      if (!aIsCurrent && bIsCurrent) return 1;
      
      // Secondary sort by name
      return a.name.localeCompare(b.name);
    });
  }, [procedures, currentDept, selectedPatient, appointments, formData.procedureId, formData.date, formData.id]);

  const [hasManuallySelectedShift, setHasManuallySelectedShift] = useState(false);
  const [hasManuallySelectedTime, setHasManuallySelectedTime] = useState(false);
  const [hasManuallySelectedEndTime, setHasManuallySelectedEndTime] = useState(false);

  // Memoize patient appointments on the active date for faster conflict checking
  const patientAppointmentsOnDate = useMemo(() => {
    if (!formData.patientId || !formData.date) return [];
    return appointments.filter(
      a =>
        !a.isDeleted &&
        a.patientId === formData.patientId &&
        a.date === formData.date &&
        a.id !== formData.id
    );
  }, [formData.patientId, formData.date, appointments, formData.id]);

  // Count Xét nghiệm, CĐHA, PHCN as busy for the patient when suggesting shifts for ward procedures.
  // Only skip deleted appointments, same-draw lab-vs-lab, and non-support independent procedures.
  const patientBusyAppointmentsOnDate = useMemo(() => {
    const isCurrentSupport = isTimeOnlySupportProcedure(currentProc, formData.deptId);
    const isCurrentLab = isLabProcedure(currentProc, formData.deptId);
    return patientAppointmentsOnDate.filter(a => {
      const aProc = procedures.find(p => p.id === a.procedureId);
      const isApptSupport = isTimeOnlySupportProcedure(aProc, a.deptId);
      if (isCurrentLab && isLabProcedure(aProc, a.deptId)) return false;
      if (!isCurrentSupport && !isApptSupport && Boolean(currentProc?.isIndependent) !== Boolean(aProc?.isIndependent)) {
        return false;
      }
      return true;
    });
  }, [patientAppointmentsOnDate, procedures, currentProc, formData.deptId]);

  useEffect(() => {
    if (isMachineShiftRequired && !hasManuallySelectedShift) {
      const shift = machineShifts.find(s => 
        s.procedureId === formData.procedureId && 
        s.date === formData.date && 
        s.startTime <= formData.startTime && 
        s.endTime >= formData.endTime
      );
      if (shift && shift.id !== formData.machineShiftId) {
        setFormData(prev => ({
          ...prev,
          assignedMachineId: shift.machineId,
          machineShiftId: shift.id,
          staffId: shift.staffId,
          assistant1Id: shift.assistant1Id || '',
          assistant2Id: shift.assistant2Id || ''
        }));
      }
    }
  }, [isMachineShiftRequired, machineShifts, formData.procedureId, formData.date, formData.startTime, formData.endTime, hasManuallySelectedShift]);

  // Reset flags when primary fields change
  useEffect(() => {
    // Only reset if it's NOT the initial mount or if the values actually changed from initialData
    const isNew = !initialData?.id;
    if (!isNew) return; // Don't trigger resets for existing appointments on mount
    
    setHasManuallySelectedShift(false);
    setHasManuallySelectedTime(false);
    setHasManuallySelectedEndTime(false);
  }, [formData.procedureId, formData.staffId, formData.date]);

  // Keep formData in sync if the selected shift is modified
  useEffect(() => {
    if (formData.machineShiftId) {
      const linkedShift = machineShifts.find(s => s.id === formData.machineShiftId);
      if (linkedShift) {
        setFormData(prev => {
          // CRITICAL: Only update time automatically if:
          // 1. It's a new appointment (no ID)
          // 2. OR the user manually selected a DIFFERENT shift (hasManuallySelectedShift)
          const isExisting = !!initialData?.id;
          const shouldUpdateST = (!isExisting || hasManuallySelectedShift) && prev.startTime !== linkedShift.startTime;
          const shouldUpdateET = (!isExisting || hasManuallySelectedShift) && prev.endTime !== linkedShift.endTime;
          
          const shouldUpdateMachine = prev.assignedMachineId !== linkedShift.machineId;
          const shouldUpdateStaff = prev.staffId !== linkedShift.staffId;
          const shouldUpdateAsst1 = prev.assistant1Id !== (linkedShift.assistant1Id || '');
          const shouldUpdateAsst2 = prev.assistant2Id !== (linkedShift.assistant2Id || '');

          if (shouldUpdateST || shouldUpdateET || shouldUpdateMachine || shouldUpdateStaff || shouldUpdateAsst1 || shouldUpdateAsst2) {
            return {
              ...prev,
              assignedMachineId: linkedShift.machineId,
              staffId: linkedShift.staffId,
              assistant1Id: linkedShift.assistant1Id || '',
              assistant2Id: linkedShift.assistant2Id || '',
              startTime: shouldUpdateST ? linkedShift.startTime : prev.startTime,
              endTime: shouldUpdateET ? linkedShift.endTime : prev.endTime
            };
          }
          return prev;
        });
      }
    }
  }, [machineShifts, formData.machineShiftId, hasManuallySelectedShift, initialData?.id]);

  const allowSameAsst = useMemo(() => {
    if (formData.allowSameAssistant !== undefined) return formData.allowSameAssistant;
    if (currentProc?.durationOptions && formData.selectedDurationOptionId) {
      const opt = currentProc.durationOptions.find(o => o.id === formData.selectedDurationOptionId);
      if (opt && opt.allowSameAssistant !== undefined) return opt.allowSameAssistant;
    }
    return currentProc?.allowSameAssistant || false;
  }, [formData.allowSameAssistant, currentProc, formData.selectedDurationOptionId]);

  const mainStaffStatusMap = useMemo(() => {
    const map = new Map<string, boolean>();
    if (!formData.startTime || !formData.date || !formData.procedureId) return map;
    const basePayload = { ...formData, allowSameAssistant: allowSameAsst };
    for (const s of eligibleStaff) {
      const res = checkConflict(
        formData.startTime!, 
        formData.endTime!, 
        formData.date!, 
        s.id, 
        formData.patientId, 
        appointments, 
        staff, 
        procedures, 
        attendanceRecords, 
        patients, 
        formData.procedureId, 
        formData.id, 
        formData.assistant1Id, 
        formData.assistant2Id, 
        { ...basePayload, staffId: s.id }
      );
      const hasRealConflict = res.conflictDetails.some(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
      map.set(s.id, !hasRealConflict);
    }
    return map;
  }, [eligibleStaff, formData.startTime, formData.endTime, formData.date, formData.procedureId, formData.patientId, formData.id, formData.assistant1Id, formData.assistant2Id, allowSameAsst, appointments, staff, procedures, attendanceRecords, patients]);

  const sortedEligibleStaff = useMemo(() => {
    if (!formData.startTime || !formData.date) return eligibleStaff;
    
    return [...eligibleStaff].sort((a, b) => {
      const aOk = mainStaffStatusMap.get(a.id) ? 1 : 0;
      const bOk = mainStaffStatusMap.get(b.id) ? 1 : 0;
      return bOk - aOk;
    });
  }, [eligibleStaff, formData.startTime, formData.date, mainStaffStatusMap]);

  const assistant1StatusMap = useMemo(() => {
    const map = new Map<string, boolean>();
    if (!formData.startTime || !formData.date || !formData.procedureId) return map;
    const basePayload = { ...formData, allowSameAssistant: allowSameAsst };
    for (const s of eligibleAssistants) {
      const asst2ToCheck = allowSameAsst ? s.id : formData.assistant2Id;
      const res = checkConflict(
        formData.startTime!, 
        formData.endTime!, 
        formData.date!, 
        formData.staffId || 'temp', 
        formData.patientId, 
        appointments, 
        staff, 
        procedures, 
        attendanceRecords, 
        patients, 
        formData.procedureId, 
        formData.id, 
        s.id, 
        asst2ToCheck, 
        basePayload
      );
      const hasRealConflict = res.conflictDetails.some(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
      map.set(s.id, !hasRealConflict);
    }
    return map;
  }, [eligibleAssistants, formData.staffId, formData.assistant2Id, formData.startTime, formData.endTime, formData.date, formData.procedureId, allowSameAsst, appointments, staff, procedures, attendanceRecords, patients, formData.patientId, formData.id]);

  const sortedAssistants1 = useMemo(() => {
    const list = eligibleAssistants.filter(s => s.id !== formData.staffId && (allowSameAsst || s.id !== formData.assistant2Id));
    if (!formData.startTime || !formData.date) return list;
    
    return [...list].sort((a, b) => {
      const aOk = assistant1StatusMap.get(a.id) ? 1 : 0;
      const bOk = assistant1StatusMap.get(b.id) ? 1 : 0;
      return bOk - aOk;
    });
  }, [eligibleAssistants, formData.staffId, formData.assistant2Id, formData.startTime, formData.date, allowSameAsst, assistant1StatusMap]);

  const assistant2StatusMap = useMemo(() => {
    const map = new Map<string, boolean>();
    if (!formData.startTime || !formData.date || !formData.procedureId) return map;
    const basePayload = { ...formData, allowSameAssistant: allowSameAsst };
    for (const s of eligibleAssistants) {
      const res = checkConflict(
        formData.startTime!, 
        formData.endTime!, 
        formData.date!, 
        formData.staffId || 'temp', 
        formData.patientId, 
        appointments, 
        staff, 
        procedures, 
        attendanceRecords, 
        patients, 
        formData.procedureId, 
        formData.id, 
        formData.assistant1Id, 
        s.id, 
        basePayload
      );
      const hasRealConflict = res.conflictDetails.some(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
      map.set(s.id, !hasRealConflict);
    }
    return map;
  }, [eligibleAssistants, formData.staffId, formData.assistant1Id, formData.startTime, formData.endTime, formData.date, formData.procedureId, allowSameAsst, appointments, staff, procedures, attendanceRecords, patients, formData.patientId, formData.id]);

  const sortedAssistants2 = useMemo(() => {
    const list = eligibleAssistants.filter(s => s.id !== formData.staffId && (allowSameAsst || s.id !== formData.assistant1Id));
    if (!formData.startTime || !formData.date) return list;

    return [...list].sort((a, b) => {
      const aOk = assistant2StatusMap.get(a.id) ? 1 : 0;
      const bOk = assistant2StatusMap.get(b.id) ? 1 : 0;
      return bOk - aOk;
    });
  }, [eligibleAssistants, formData.staffId, formData.assistant1Id, formData.startTime, formData.date, allowSameAsst, assistant2StatusMap]);

  const hasAnyStaff = Boolean(formData.staffId || formData.assistant1Id || formData.assistant2Id);

  const availableTimeData = useMemo(() => {
    if (!formData.date || !currentProc || !hasAnyStaff) return { blocks: [], reason: null };
    return getAvailableTimeBlocks(
      formData.date,
      currentProc,
      formData.staffId || '',
      formData.patientId,
      appointments,
      staff,
      procedures,
      attendanceRecords,
      patients,
      formData.assistant1Id || undefined,
      formData.assistant2Id || undefined,
      formData.id,
      { ...formData, assignedMachineId: undefined }
    );
  }, [formData.date, currentProc, hasAnyStaff, formData.staffId, formData.patientId, appointments, staff, procedures, attendanceRecords, patients, formData.assistant1Id, formData.assistant2Id, formData.id, formData.selectedDurationOptionId, formData.mainBusyStart, formData.mainBusyEnd, formData.asst1BusyStart, formData.asst1BusyEnd, formData.asst2BusyStart, formData.asst2BusyEnd]);

  const needsAssistant1 = useMemo(() => {
    if (formData.needsAssistant1 !== undefined) return formData.needsAssistant1;
    if (initialData?.needsAssistant1 !== undefined) return initialData.needsAssistant1;
    if (formData.assistant1Id) return true;
    if (initialData?.assistant1Id) return true;
    if (formData.asst1BusyEnd && formData.asst1BusyEnd > 0) return true;
    if (initialData?.asst1BusyEnd && initialData.asst1BusyEnd > 0) return true;

    if (!currentProc) return false;
    const optId = formData.selectedDurationOptionId;
    let selectedOpt = currentProc.durationOptions?.find(o => o.id === optId);
    if (!selectedOpt && (!optId || optId === 'default')) {
      selectedOpt = currentProc.durationOptions?.find(o => o.isDefault);
    }
    const asst1End = selectedOpt ? (selectedOpt.asst1BusyEnd ?? 0) : (currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes ?? 0);
    return asst1End > 0;
  }, [currentProc, formData.selectedDurationOptionId, formData.assistant1Id, initialData?.assistant1Id, formData.asst1BusyEnd, initialData?.asst1BusyEnd, formData.needsAssistant1, initialData?.needsAssistant1]);

  const needsAssistant2 = useMemo(() => {
    if (formData.needsAssistant2 !== undefined) return formData.needsAssistant2;
    if (initialData?.needsAssistant2 !== undefined) return initialData.needsAssistant2;
    if (formData.assistant2Id) return true;
    if (initialData?.assistant2Id) return true;
    if (formData.asst2BusyEnd && formData.asst2BusyEnd > 0) return true;
    if (initialData?.asst2BusyEnd && initialData.asst2BusyEnd > 0) return true;

    if (!currentProc) return false;
    const optId = formData.selectedDurationOptionId;
    let selectedOpt = currentProc.durationOptions?.find(o => o.id === optId);
    if (!selectedOpt && (!optId || optId === 'default')) {
      selectedOpt = currentProc.durationOptions?.find(o => o.isDefault);
    }
    const asst2End = selectedOpt ? (selectedOpt.asst2BusyEnd ?? 0) : (currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes ?? 0);
    return asst2End > 0;
  }, [currentProc, formData.selectedDurationOptionId, formData.assistant2Id, initialData?.assistant2Id, formData.asst2BusyEnd, initialData?.asst2BusyEnd, formData.needsAssistant2, initialData?.needsAssistant2]);

  const availableTimeBlocks = availableTimeData.blocks;
  const unavailableReason = availableTimeData.reason;

  const isCurrentTimeValid = useMemo(() => {
    if (!formData.startTime || !formData.date || !formData.procedureId) return false;
    return !conflictData.hasConflict && !conflictData.conflictDetails.some(c => c.level === 1 && !c.message.toLowerCase().includes('chưa chọn'));
  }, [formData.startTime, formData.date, formData.procedureId, conflictData.hasConflict, conflictData.conflictDetails]);

  const selectedMachineActiveSlots = useMemo(() => {
    if (!formData.assignedMachineId || !formData.date || !currentProc || (currentProc.machineCapacity || 1) <= 1) return [];
    
    const machineApps = appointments.filter(appt => 
        appt.date === formData.date && 
        appt.id !== formData.id && 
        appt.assignedMachineId === formData.assignedMachineId
    );

    const slotsMap = new Map<string, number>();
    machineApps.forEach(appt => {
      const key = `${appt.startTime} - ${appt.endTime}`;
      slotsMap.set(key, (slotsMap.get(key) || 0) + 1);
    });

    return Array.from(slotsMap.entries()).map(([time, count]) => ({ time, count }));
  }, [formData.assignedMachineId, formData.date, currentProc, appointments, formData.id]);

  const lockedStaff = useMemo(() => {
    if (!formData.assignedMachineId || !formData.date || !formData.startTime || !formData.endTime || !currentProc) return null;
    if ((currentProc.machineCapacity || 1) <= 1) return null;
    
    const existingAppt = appointments.find(a => 
      a.date === formData.date && 
      a.assignedMachineId === formData.assignedMachineId && 
      a.startTime === formData.startTime && 
      a.endTime === formData.endTime &&
      a.id !== formData.id
    );
    
    if (existingAppt) {
      return {
        staffId: existingAppt.staffId
      };
    }
    return null;
  }, [formData.assignedMachineId, formData.date, formData.startTime, formData.endTime, currentProc, appointments, formData.id]);

  useEffect(() => {
    if (lockedStaff?.staffId) {
      setFormData(prev => {
        if (prev.staffId !== lockedStaff.staffId) {
          return {
            ...prev,
            staffId: lockedStaff.staffId
          };
        }
        return prev;
      });
    }
  }, [lockedStaff]);

  useEffect(() => {
    if (allowSameAsst) {
      setFormData(prev => {
        const expectedAsst2 = prev.assistant1Id || '';
        if (prev.assistant2Id !== expectedAsst2) {
          return { ...prev, assistant2Id: expectedAsst2 };
        }
        return prev;
      });
    }
  }, [allowSameAsst, formData.assistant1Id]);

  useEffect(() => {
    // CRITICAL: Only auto-find slot for NEW appointments (no ID) 
    // AND if the user hasn't already manually adjusted something.
    if (initialData?.id || formData.id) return;

    if (formData.procedureId && hasAnyStaff && formData.date && !initialData?.startTime && !hasManuallySelectedTime) {
        const proc = procedures.find(p => p.id === formData.procedureId);
        if (proc) {
            const slot = findAvailableSlot(formData.date, proc, formData.staffId || '', formData.patientId || '', appointments, staff, procedures, attendanceRecords, patients, formData.assistant1Id, formData.assistant2Id, formData.id, formData);
            if (slot && slot.startTime) {
                setFormData(prev => ({ ...prev, startTime: slot.startTime, endTime: slot.endTime }));
            } else {
                // Set default time to trigger checkConflict and show warnings
                let defaultStart = '07:30';
                if (selectedPatient?.admissionDate && formData.date) {
                  const admDate = getLocalDateString(selectedPatient.admissionDate);
                  if (formData.date === admDate) {
                    const admMin = getLocalTimeMinutes(selectedPatient.admissionDate);
                    if (admMin !== null && admMin > 450) {
                      defaultStart = minutesToTimeString(admMin);
                    }
                  }
                }
                const defaultEnd = addMinutesToTime(defaultStart, proc.durationMinutes);
                setFormData(prev => ({ ...prev, startTime: defaultStart, endTime: defaultEnd }));
            }
        }
    }
  }, [formData.procedureId, hasAnyStaff, formData.staffId, formData.date, formData.assistant1Id, formData.assistant2Id, hasManuallySelectedTime, formData.id, initialData?.id, initialData?.startTime, appointments, staff, procedures, attendanceRecords, patients]);

  useEffect(() => {
    // If appointment is for a new appointment and current startTime is before patient's admission time on that date, adjust it
    if (!initialData?.id && !formData.id && selectedPatient?.admissionDate && formData.date) {
      const admDate = getLocalDateString(selectedPatient.admissionDate);
      if (formData.date === admDate) {
        const admMin = getLocalTimeMinutes(selectedPatient.admissionDate);
        if (admMin !== null && (!formData.startTime || timeStringToMinutes(formData.startTime) < admMin)) {
          const newStart = minutesToTimeString(admMin);
          const duration = currentProc?.durationMinutes || 25;
          setFormData(prev => ({
            ...prev,
            startTime: newStart,
            endTime: addMinutesToTime(newStart, duration)
          }));
        }
      }
    }
  }, [formData.patientId, formData.date, selectedPatient, initialData?.id, formData.id, currentProc]);

  useEffect(() => {
    if (formData.procedureId && formData.startTime) {
      const proc = procedures.find(p => p.id === formData.procedureId);
      if (proc) {
        const selectedOpt = proc.durationOptions?.find(opt => opt.id === formData.selectedDurationOptionId);
        const duration = selectedOpt ? selectedOpt.durationMinutes : proc.durationMinutes;
        const calculatedEndTime = addMinutesToTime(formData.startTime, duration);
        
        // Only update automatically if:
        // 1. It's a new appointment (no ID)
        // 2. OR the user manually selected a new time/procedure (hasManuallySelectedTime is true)
        // 3. AND the user has NOT manually edited the end time directly (hasManuallySelectedEndTime is false)
        // 4. AND the current endTime is different from the calculated one
        const isExisting = !!initialData?.id || !!formData.id;
        const procedureChanged = formData.procedureId !== initialData?.procedureId;
        const optionChanged = formData.selectedDurationOptionId !== initialData?.selectedDurationOptionId;
        
        if (!hasManuallySelectedEndTime && (!isExisting || hasManuallySelectedTime || procedureChanged || optionChanged) && formData.endTime !== calculatedEndTime) {
          setFormData(prev => ({
            ...prev,
            endTime: calculatedEndTime
          }));
        }
      }
    }
  }, [formData.procedureId, formData.startTime, hasManuallySelectedTime, hasManuallySelectedEndTime, formData.id, initialData?.id, initialData?.procedureId, formData.endTime, procedures, formData.selectedDurationOptionId]);

  useEffect(() => {
    if (formData.startTime && formData.endTime && formData.patientId && formData.date) {
      const result = checkConflict(
        formData.startTime,
        formData.endTime,
        formData.date,
        formData.staffId || '',
        formData.patientId,
        appointments,
        staff,
        procedures,
        attendanceRecords,
        patients,
        formData.procedureId,
        formData.id,
        formData.assistant1Id,
        formData.assistant2Id,
        formData
      );
      
      // Merge logic chặn vào viện / ra viện vào conflict data
      if (isBeforeAdmission && selectedPatient?.admissionDate) {
        result.hasConflict = true;
        const admissionDateStr = getLocalDateString(selectedPatient.admissionDate);
        const admissionMin = getLocalTimeMinutes(selectedPatient.admissionDate);
        const timeStr = admissionMin !== null ? minutesToTimeString(admissionMin) : '';
        const msg = `Lịch trình bắt đầu lúc ${formData.startTime} trước giờ bệnh nhân vào viện (${timeStr} ngày ${formatDate(admissionDateStr)}).`;
        if (!result.conflictDetails.some(c => c.message.includes("trước giờ bệnh nhân vào viện") || c.message.includes("chưa vào viện"))) {
          result.conflictDetails.push({ message: msg, level: 1 });
        }
      }

      if (isAfterDischarge) {
        result.hasConflict = true;
        result.conflictDetails.push({ message: `Bệnh nhân đã ra viện vào ngày ${new Date(selectedPatient!.dischargeDate!).toLocaleDateString('vi-VN')}. Không thể chỉ định sau ngày này.`, level: 1 });
      }

      const currentProc = procedures.find(p => p.id === formData.procedureId);
      if (currentProc?.requireMachine && !formData.assignedMachineId && !result.assignedMachineId) {
        result.conflictDetails.push({ message: `Chưa chọn máy thực hiện.`, level: 1 });
      }

      if (formData.staffId && currentProc) {
        const mainStaff = staff.find(s => s.id === formData.staffId);
        if (mainStaff && !mainStaff.mainCapabilityIds?.includes(formData.procedureId || '')) {
          result.hasConflict = true;
          result.conflictDetails.push({ message: `Nhân sự ${mainStaff.name} không phù hợp thực hiện chính lịch trình này.`, level: 1 });
        }
      }

      if (formData.assistant1Id && currentProc) {
        const asst1 = staff.find(s => s.id === formData.assistant1Id);
        if (asst1 && !asst1.assistantCapabilityIds?.includes(formData.procedureId || '')) {
          result.hasConflict = true;
          result.conflictDetails.push({ message: `Nhân sự ${asst1.name} không phù hợp phụ lịch trình này.`, level: 1 });
        }
      }

      if (formData.assistant2Id && currentProc) {
        const asst2 = staff.find(s => s.id === formData.assistant2Id);
        if (asst2 && !asst2.assistantCapabilityIds?.includes(formData.procedureId || '')) {
          result.hasConflict = true;
          result.conflictDetails.push({ message: `Nhân sự ${asst2.name} không phù hợp phụ lịch trình này.`, level: 1 });
        }
      }

      if (formData.assignedMachineId && currentProc) {
        if (!currentProc.availableMachines?.includes(formData.assignedMachineId)) {
          result.hasConflict = true;
          result.conflictDetails.push({ message: `Máy ${formData.assignedMachineId} không phù hợp với lịch trình này.`, level: 1 });
        }
      }

      // Re-evaluate hasConflict to exclude any missing selections ("chưa chọn")
      result.hasConflict = result.conflictDetails.some(c => 
        c.level === 1 && 
        !c.message.toLowerCase().includes("chưa chọn")
      );

      setConflictData(result);
    }
  }, [formData.startTime, formData.endTime, formData.staffId, formData.patientId, formData.date, formData.assignedMachineId, isBeforeAdmission, isAfterDischarge, selectedPatient, formData.assistant1Id, formData.assistant2Id, formData.mainBusyStart, formData.mainBusyEnd, formData.asst1BusyStart, formData.asst1BusyEnd, formData.asst2BusyStart, formData.asst2BusyEnd, formData.procedureId, formData.selectedDurationOptionId, formData.allowSameAssistant, appointments, staff, procedures, attendanceRecords, patients]);

  // Tự động nhận máy gợi ý nếu chưa chọn máy hoặc máy hiện tại bị xung đột
  useEffect(() => {
    if (currentProc?.requireMachine && !isMachineShiftRequired && conflictData.assignedMachineId) {
      const currentMachineConflict = conflictData.conflictDetails.some(d => 
        d.message.includes(`Máy ${formData.assignedMachineId}`) && d.level === 1
      );
      
      if (!formData.assignedMachineId || currentMachineConflict) {
        setFormData(prev => ({ ...prev, assignedMachineId: conflictData.assignedMachineId }));
      }
    }
  }, [currentProc, formData.assignedMachineId, conflictData.assignedMachineId, isMachineShiftRequired, conflictData.conflictDetails]);

  const handleCreateShift = () => {
    if (!newShiftData.machineId || !newShiftData.staffId || !newShiftData.startTime || !newShiftData.endTime || !currentProc) return;
    
    // Check overlap
    const isOverlapping = (s1: {start: string, end: string}, s2: {start: string, end: string}) => s1.start < s2.end && s2.start < s1.end;
    const hasOverlap = machineShifts.filter(s => s.date === formData.date && s.machineId === newShiftData.machineId).some(s => isOverlapping({start: s.startTime, end: s.endTime}, {start: newShiftData.startTime!, end: newShiftData.endTime!}));
    
    if (hasOverlap) {
      alert(`Máy ${newShiftData.machineId} đã có ca trực trùng khung giờ này.`);
      return;
    }

    onAddShift({
      ...newShiftData as any,
      date: formData.date!,
      procedureId: currentProc.id,
      deptId: currentDept.id
    });
    setIsCreatingShift(false);
  };

  const handleUpdateExistingShift = () => {
    if (!editingShiftId || !newShiftData.machineId || !newShiftData.staffId || !newShiftData.startTime || !newShiftData.endTime || !currentProc) return;
    
    // Check overlap
    const isOverlapping = (s1: {start: string, end: string}, s2: {start: string, end: string}) => s1.start < s2.end && s2.start < s1.end;
    const hasOverlap = machineShifts.some(s => 
      s.id !== editingShiftId && 
      s.date === formData.date && 
      s.machineId === newShiftData.machineId && 
      isOverlapping({start: s.startTime, end: s.endTime}, {start: newShiftData.startTime!, end: newShiftData.endTime!})
    );
    
    if (hasOverlap) {
      alert(`Máy ${newShiftData.machineId} đã có ca trực trùng khung giờ này.`);
      return;
    }

    onUpdateShift(editingShiftId, {
      ...newShiftData,
      date: formData.date!,
      procedureId: currentProc.id,
    }, true);
    setEditingShiftId(null);
    setIsCreatingShift(false);
  };

  const getShiftConflicts = (shift: MachineShift) => {
    const details: string[] = [];
    
    // Overlap check
    const isOverlapping = (s1: {start: string, end: string}, s2: {start: string, end: string}) => s1.start < s2.end && s2.start < s1.end;
    const hasOverlap = machineShifts.some(s => s.id !== shift.id && s.date === shift.date && s.machineId === shift.machineId && isOverlapping({start: s.startTime, end: s.endTime}, {start: shift.startTime, end: shift.endTime}));
    
    if (hasOverlap) {
      details.push(`Trùng giờ trên máy ${shift.machineId}`);
    }

    // Attendance check
    const isHoliday = attendanceRecords.some(r => (r.staffId === `holiday_dept_${shift.deptId}` || r.staffId === `holiday_${shift.deptId}`) && r.date === shift.date && r.status === AttendanceStatus.OFF_FULL);
    const staffMember = staff.find(s => s.id === shift.staffId);
    
    if (isHoliday) {
      const attendance = attendanceRecords.find(r => r.staffId === shift.staffId && r.date === shift.date);
      if (!attendance || attendance.status !== AttendanceStatus.DUTY) {
         details.push(`Nhân sự ${staffMember?.name || 'này'} không có lịch trực vào ngày nghỉ toàn khoa.`);
      }
    } else {
      const offRecord = attendanceRecords.find(r => r.staffId === shift.staffId && r.date === shift.date && r.status !== AttendanceStatus.PRESENT);
      if (offRecord) {
        const shiftStartMin = timeStringToMinutes(shift.startTime);
        
        let isOff = false;
        if (offRecord.status === AttendanceStatus.OFF_FULL) isOff = true;
        if (offRecord.status === AttendanceStatus.OFF_MORNING && shiftStartMin < 689) isOff = true;
        if (offRecord.status === AttendanceStatus.OFF_AFTERNOON && shiftStartMin >= 811) isOff = true;

        if (isOff) {
          details.push(`Nhân sự ${staffMember?.name || 'này'} có lịch nghỉ ${offRecord.status === AttendanceStatus.OFF_FULL ? 'cả ngày' : offRecord.status === AttendanceStatus.OFF_MORNING ? 'buổi sáng' : 'buổi chiều'}`);
        }
      }
    }

    return details;
  };

  const handleCreatePatient = () => {
    const { code, name, dob, bedNumber, roomNumber, bedType, insuranceLevel, note } = newPatientData;
    const trimmedCode = (code || '').trim();
    const trimmedName = (name || '').trim();
    if (!trimmedCode) {
      alert("Vui lòng nhập mã bệnh án!");
      return;
    }
    if (!trimmedName) {
      alert("Vui lòng nhập họ tên bệnh nhân!");
      return;
    }

    const duplicateCode = patients.find(p =>
      (p.code || '').trim().toLowerCase() === trimmedCode.toLowerCase() &&
      p.status === 'TREATING' &&
      p.admittedByDeptId === currentDept.id
    );
    if (duplicateCode) {
      alert(`Mã bệnh án "${trimmedCode}" đã tồn tại ở bệnh nhân ${duplicateCode.name} đang điều trị trong khoa. Vui lòng kiểm tra lại!`);
      return;
    }

    if (bedNumber) {
        const duplicate = patients.find(p => 
            p.bedNumber === bedNumber && 
            p.roomNumber === roomNumber && 
            p.status === 'TREATING' && 
            p.admittedByDeptId === currentDept.id
        );
        if (duplicate) {
            alert(`Giường ${bedNumber}${roomNumber ? ` phòng ${roomNumber}` : ''} đang có bệnh nhân ${duplicate.name} nằm. Vui lòng chọn giường khác!`);
            return;
        }
    }

    const newId = 'p_' + Math.random().toString(36).substr(2, 5);
    const admissionDate = new Date().toISOString();
    const p: Patient = { 
      id: newId, 
      name: trimmedName, 
      dob: dob || '1990-01-01', 
      code: trimmedCode, 
      gender: 'Nam', 
      bedNumber: bedNumber || '', 
      roomNumber, 
      bedType,
      admissionDate, 
      status: PatientStatus.TREATING, 
      admittedByDeptId: currentDept.id,
      insuranceLevel,
      note
    };
    onAddPatient(p);
    setFormData({ ...formData, patientId: newId });
    setNewPatientData({
      code: '',
      name: '',
      dob: '',
      bedNumber: '',
      roomNumber: '',
      bedType: 'Nội trú',
      insuranceLevel: '100%',
      note: ''
    });
    setIsAddingNewPatient(false);
  };

  const renderFieldWarnings = (keywords: string[]) => {
    const relevantConflicts = conflictData.conflictDetails.filter(d => 
      keywords.some(k => d.message.toLowerCase().includes(k.toLowerCase()))
    );
    if (relevantConflicts.length === 0) return null;
    return (
      <div className="mt-1 space-y-1">
        {relevantConflicts.map((d, i) => (
          <p key={i} className={`text-[10px] font-bold flex items-start gap-1 ${d.level === 1 ? 'text-rose-500' : 'text-amber-500'}`}>
            <AlertTriangle size={10} className="mt-0.5 shrink-0" /> {d.message}
          </p>
        ))}
      </div>
    );
  };

  const getDisabledReason = () => {
    if (!hasEditPermission) return "Tài khoản không có quyền chỉnh sửa lịch trình ở khoa này (Chế độ xem)";
    if (!formData.patientId) return "Vui lòng chọn bệnh nhân";
    if (!formData.procedureId) return "Vui lòng chọn lịch trình";
    if (!formData.staffId) return "Vui lòng chọn người thực hiện";
    if (!formData.startTime || !formData.endTime) return "Vui lòng nhập giờ thực hiện";
    if (isMachineShiftRequired && !formData.machineShiftId) return "Lịch trình này bắt buộc phải chọn ca máy làm việc";
    if (currentProc?.requireMachine && !formData.assignedMachineId) return "Lịch trình này yêu cầu chọn máy thực hiện";

    // Enforce assistant selection if required by the procedure
    if (currentProc) {
      if (needsAssistant1 && !formData.assistant1Id) return "Vui lòng chọn người phụ 1";
      if (needsAssistant2 && !formData.assistant2Id) return "Vui lòng chọn người phụ 2";
    }

    if (isBeforeAdmission) {
      if (selectedPatient?.admissionDate) {
        const admMin = getLocalTimeMinutes(selectedPatient.admissionDate);
        const timeStr = admMin !== null ? minutesToTimeString(admMin) : '';
        return `Không thể chỉ định trước giờ bệnh nhân vào viện (${timeStr})`;
      }
      return "Không thể chỉ định trước giờ bệnh nhân vào viện";
    }

    if (isAfterDischarge) {
      return "Không thể chỉ định sau ngày bệnh nhân đã ra viện";
    }

    // Block saving if there is a hard level-1 scheduling conflict
    // User requested to allow saving even with errors, so we only warn but don't disable the button
    // unless it's a missing selection error (already handled above)
    /*
    if (conflictData.hasConflict) {
      const firstRealConflict = conflictData.conflictDetails.find(c => 
        c.level === 1 && 
        !c.message.toLowerCase().includes("chưa chọn")
      );
      if (firstRealConflict) {
        return firstRealConflict.message;
      }
    }
    */

    return null;
  };

  if (!isOpen) return null;

  const disabledReason = getDisabledReason();

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="bg-white rounded-3xl shadow-2xl w-full max-w-[1380px] h-[92vh] min-h-[720px] max-h-[96vh] overflow-hidden flex flex-col"
        >
          <div className="bg-white border-b border-slate-100 px-6 py-3 flex justify-between items-center shrink-0">
            <div className="flex items-center gap-3.5">
              <div className="bg-primary/10 p-2 rounded-xl text-primary">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-slate-900 tracking-tight leading-tight">
                    {formData.id ? 'Cập nhật chỉ định' : 'Chỉ định lịch trình'}
                  </h2>
                  {!hasEditPermission && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 flex items-center gap-1 border border-amber-200">
                      <Shield size={12} className="text-amber-600" /> Chỉ xem
                    </span>
                  )}
                </div>
                <p className="text-xs font-medium text-slate-500">Hệ thống quản lý lâm sàng Hospital medflow</p>
              </div>
            </div>
            <button 
              onClick={onClose} 
              className="p-1.5 hover:bg-slate-100 rounded-xl transition-all text-slate-400 hover:text-slate-600"
            >
              <LogOut className="w-5 h-5 rotate-180" />
            </button>
          </div>

          <form className="p-0 overflow-hidden flex-1 flex flex-col" onSubmit={(e) => e.preventDefault()}>
            <div className="grid grid-cols-3 divide-x divide-slate-100 flex-1 overflow-hidden">
              {/* CỘT 1: THÔNG TIN BỆNH NHÂN */}
              <div className="flex flex-col overflow-hidden bg-slate-50/50">
                <div className="px-5 py-2.5 border-b border-slate-100 flex items-center justify-between bg-white/50 backdrop-blur-sm">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <User size={16} className="text-primary" /> Thông tin bệnh nhân
                  </h3>
                  {!isAddingNewPatient && hasEditPermission && (
                    <button 
                      type="button" 
                      onClick={() => setIsAddingNewPatient(true)} 
                      className="text-xs font-bold text-primary hover:text-primary/80 flex items-center gap-1.5 transition-all bg-primary/5 px-2.5 py-1 rounded-lg"
                    >
                      <UserPlus size={14} /> THÊM MỚI
                    </button>
                  )}
                </div>
                <div className="px-5 py-3 space-y-2.5 overflow-y-auto flex-1 scrollbar-thin scroll-smooth">
                  {isAddingNewPatient ? (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-6 border border-blue-500 bg-white rounded-2xl space-y-4 shadow-sm shadow-blue-100"
                    >
                      <div className="space-y-2">
                         <label className="text-xs font-semibold text-slate-600">Mã bệnh án <span className="text-rose-500">*</span></label>
                         <input 
                           required
                           placeholder="VD: BA26009970" 
                           className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono font-bold transition-all bg-slate-50/50 placeholder:font-sans placeholder:font-normal" 
                           value={newPatientData.code} 
                           onChange={e => setNewPatientData({...newPatientData, code: e.target.value})} 
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="text-xs font-semibold text-slate-600">Họ tên bệnh nhân <span className="text-rose-500">*</span></label>
                         <input 
                           required
                           placeholder="Nhập họ và tên..." 
                           className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium transition-all bg-slate-50/50" 
                           value={newPatientData.name} 
                           onChange={e => setNewPatientData({...newPatientData, name: e.target.value})} 
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="text-xs font-semibold text-slate-600">Tuổi & Năm sinh</label>
                         <div className="flex gap-2">
                             <div className="relative w-28 shrink-0">
                               <input 
                                  type="number"
                                  className="w-full p-3.5 pr-8 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-slate-50/50"
                                  placeholder="Tuổi"
                                  value={newPatientData.dob ? calculateAge(newPatientData.dob) : ''}
                                  onChange={e => {
                                      const ageStr = e.target.value;
                                      const ageNum = parseInt(ageStr, 10);
                                      if (!isNaN(ageNum) && ageNum >= 0 && ageNum <= 150) {
                                          const currentYear = new Date().getFullYear();
                                          const dobYear = currentYear - ageNum;
                                          setNewPatientData(prev => ({ ...prev, dob: `${dobYear}-01-01` }));
                                      } else if (ageStr === '') {
                                          setNewPatientData(prev => ({ ...prev, dob: '' }));
                                      }
                                  }}
                               />
                               <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">tuổi</span>
                             </div>
                             <div className="relative flex-1">
                                <input 
                                   type="number"
                                   className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium bg-slate-50/50 placeholder:text-slate-300"
                                   placeholder="Năm sinh"
                                   value={newPatientData.dob ? newPatientData.dob.split('-')[0] : ''}
                                   onChange={e => {
                                       const yearStr = e.target.value;
                                       const year = parseInt(yearStr, 10);
                                       if (yearStr.length === 4 && !isNaN(year)) {
                                           setNewPatientData(prev => ({ ...prev, dob: `${year}-01-01` }));
                                       } else if (yearStr === '') {
                                           setNewPatientData(prev => ({ ...prev, dob: '' }));
                                       } else if (yearStr.length < 4) {
                                         if (year > 0) {
                                           setNewPatientData(prev => ({ ...prev, dob: `${year}-01-01` }));
                                         }
                                       }
                                   }}
                                />
                             </div>
                         </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                         <div className="space-y-2">
                           <label className="text-xs font-semibold text-slate-600">Giường</label>
                           <input 
                             placeholder="Số giường..." 
                             className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium bg-slate-50/50" 
                             value={newPatientData.bedNumber} 
                             onChange={e => setNewPatientData({...newPatientData, bedNumber: e.target.value})} 
                           />
                         </div>
                         <div className="space-y-2">
                            <label className="text-xs font-semibold text-slate-600">Loại giường</label>
                            <select 
                              className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium bg-slate-50/50"
                              value={newPatientData.bedType}
                              onChange={e => setNewPatientData({...newPatientData, bedType: e.target.value as any})}
                            >
                              <option value="Nội trú">Nội trú</option>
                              <option value="Nội trú ban ngày">Nội trú ban ngày</option>
                              <option value="Ngoại trú">Ngoại trú</option>
                              <option value="Khác">Khác</option>
                            </select>
                         </div>
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-slate-600">Buồng</label>
                        <input 
                          placeholder="Số buồng..." 
                          className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium bg-slate-50/50" 
                          value={newPatientData.roomNumber} 
                          onChange={e => setNewPatientData({...newPatientData, roomNumber: e.target.value})} 
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-slate-600 flex items-center gap-1"><Shield size={12}/> Mức hưởng BHYT</label>
                        <select 
                          className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium bg-slate-50/50"
                          value={newPatientData.insuranceLevel}
                          onChange={e => setNewPatientData({...newPatientData, insuranceLevel: e.target.value as any})}
                        >
                          <option value="0%">0%</option>
                          <option value="80%">80%</option>
                          <option value="95%">95%</option>
                          <option value="100%">100%</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                         <label className="text-xs font-semibold text-slate-600 flex items-center gap-1"><StickyNote size={12}/> Ghi chú</label>
                         <textarea 
                           placeholder="Ghi chú về bệnh nhân..." 
                           className="w-full p-3.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-medium bg-slate-50/50 min-h-[80px]" 
                           value={newPatientData.note} 
                           onChange={e => setNewPatientData({...newPatientData, note: e.target.value})} 
                         />
                      </div>
                      <div className="flex gap-3 justify-end pt-2">
                        <Button 
                          size="sm" 
                          variant="secondary" 
                          onClick={() => setIsAddingNewPatient(false)} 
                          className="rounded-xl px-4"
                        >
                          HỦY
                        </Button>
                        <Button 
                          size="sm" 
                          onClick={handleCreatePatient} 
                          className="rounded-xl px-4"
                        >
                          XÁC NHẬN
                        </Button>
                      </div>
                    </motion.div>
                  ) : (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Chọn bệnh nhân</label>
                        <div className="relative group">
                          <select 
                            required 
                            className={`w-full py-2 px-3.5 pr-10 border rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-slate-800 text-sm appearance-none transition-all shadow-sm group-hover:border-slate-300 ${formData.patientId ? 'border-blue-500 shadow-sm shadow-blue-100' : 'border-slate-200'}`} 
                            value={formData.patientId || ''} 
                            onChange={e => setFormData({ ...formData, patientId: e.target.value })}
                          >
                            <option value="">-- Tìm kiếm bệnh nhân --</option>
                            {patients
                              .sort((a, b) => {
                                const aIsCurrent = a.admittedByDeptId === currentDept.id;
                                const bIsCurrent = b.admittedByDeptId === currentDept.id;
                                if (aIsCurrent && !bIsCurrent) return -1;
                                if (!aIsCurrent && bIsCurrent) return 1;
                                
                                const getFirstName = (fullName: string) => {
                                  const parts = fullName.trim().split(/\s+/);
                                  return parts.length > 0 ? parts[parts.length - 1] : fullName;
                                };
                                const firstNameA = getFirstName(a.name);
                                const firstNameB = getFirstName(b.name);
                                const comp = firstNameA.localeCompare(firstNameB, 'vi');
                                if (comp === 0) {
                                  return a.name.localeCompare(b.name, 'vi');
                                }
                                return comp;
                              })
                              .map(p => (
                                <option key={p.id} value={p.id}>{p.name}{getPatientDischargeTag(p) ? ` (${getPatientDischargeTag(p)})` : ''} - {p.bedNumber}</option>
                              ))}
                          </select>
                          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none transition-colors group-hover:text-primary">
                            <Search size={18} />
                          </div>
                        </div>
                      </div>

                      {selectedPatient && (
                        <motion.div 
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="grid grid-cols-2 gap-2"
                        >
                          <div className="p-2.5 bg-white rounded-xl border border-slate-100 shadow-sm flex flex-col gap-0.5">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Loại giường</p>
                            <p className="text-sm font-semibold text-slate-700">
                              {selectedPatient.bedType || 'Nội trú'}
                            </p>
                          </div>
                          <div className="p-2.5 bg-white rounded-xl border border-slate-100 shadow-sm flex flex-col gap-0.5">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Khoa điều trị</p>
                            <p className="text-sm font-semibold text-slate-700 truncate" title={patientDept?.name}>{patientDept?.name || 'N/A'}</p>
                          </div>
                          <div className="p-2.5 bg-white rounded-xl border border-slate-100 shadow-sm flex flex-col gap-0.5">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Buồng bệnh</p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-slate-700">{selectedPatient.roomNumber || 'N/A'}</p>
                            </div>
                          </div>
                          <div className="p-2.5 bg-white rounded-xl border border-slate-100 shadow-sm flex flex-col gap-0.5">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Giường bệnh</p>
                            <p className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                              <Bed size={16} className="text-primary" /> {selectedPatient.bedNumber || 'N/A'}
                            </p>
                          </div>
                          <div className="p-2.5 bg-white rounded-xl border border-slate-100 shadow-sm flex flex-col gap-0.5 col-span-2">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Mức hưởng BHYT & Ghi chú</p>
                            <div className="flex items-center gap-2">
                              <div className={`px-2 py-0.5 rounded-lg text-xs font-bold border ${
                                selectedPatient.insuranceLevel === '0%' ? 'bg-rose-50 text-rose-700 border-rose-100' :
                                selectedPatient.insuranceLevel === '80%' ? 'bg-orange-50 text-orange-700 border-orange-100' :
                                selectedPatient.insuranceLevel === '95%' ? 'bg-lime-50 text-lime-700 border-lime-100' :
                                'bg-emerald-50 text-emerald-700 border-emerald-100'
                              }`}>
                                BHYT: {selectedPatient.insuranceLevel || '100%'}
                              </div>
                              {selectedPatient.note && (
                                <div className="text-xs font-medium text-slate-600 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-100 italic flex-1 truncate" title={selectedPatient.note}>
                                  "{selectedPatient.note}"
                                </div>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {/* TỔNG HỢP CẢNH BÁO */}
                      {(() => {
                        const safetyCheckConflicts = conflictData.conflictDetails.filter(d => 
                          !d.message.toLowerCase().includes("chưa chọn")
                        );

                        return (
                          <div className="pt-2 border-t border-slate-100">
                            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                              <AlertTriangle size={15} className="text-amber-500" /> Kiểm tra an toàn
                            </label>
                            <div className="space-y-1.5 max-h-[160px] overflow-y-auto scrollbar-thin pr-1">
                              {safetyCheckConflicts.length > 0 ? (
                                safetyCheckConflicts.map((d, i) => (
                                  <motion.div 
                                    initial={{ opacity: 0, x: -5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: i * 0.05 }}
                                    key={i} 
                                    className={`p-2.5 rounded-xl text-xs font-medium flex items-start gap-2 shadow-sm border ${d.level === 1 ? 'bg-rose-50 text-rose-600 border-rose-100' : 'bg-amber-50 text-amber-600 border-amber-100'}`}
                                  >
                                    <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                                    <span className="leading-relaxed">{d.message}</span>
                                  </motion.div>
                                ))
                              ) : (
                                <div className="p-2.5 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-xl text-xs font-medium flex items-center gap-2 shadow-sm">
                                  <CheckCircle2 size={18} className="shrink-0" /> 
                                  <span>Hệ thống không phát hiện xung đột lịch trình.</span>
                                </div>
                              )}
                              {conflictData.isOutsideOfficeHours && (
                                <div className="p-2.5 bg-amber-50 text-amber-600 border border-amber-100 rounded-xl text-xs font-medium flex items-center gap-2 shadow-sm">
                                  <Clock size={16} className="shrink-0" /> Thực hiện lịch trình ngoài giờ hành chính.
                                </div>
                              )}
                              {conflictData.isOvertime && (
                                <div className="p-2.5 bg-rose-50 text-rose-600 border border-rose-100 rounded-xl text-xs font-medium flex items-center gap-2 shadow-sm">
                                  <Clock size={16} className="shrink-0" /> Ngoài giờ làm việc bệnh viện (7h-18h).
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>

              {/* CỘT 2: CHỈ ĐỊNH LỊCH TRÌNH */}
              <div className="flex flex-col overflow-hidden bg-white">
                <div className="px-5 py-2.5 border-b border-slate-100 bg-white/50 backdrop-blur-sm">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <Activity size={16} className="text-primary" /> Chỉ định lịch trình
                  </h3>
                </div>
                <div className="px-5 py-3 space-y-2.5 overflow-y-auto flex-1 scrollbar-thin scroll-smooth">
                  {/* Nhóm 1: Thông tin cơ bản */}
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Khoa thực hiện</label>
                      <div className="py-2 px-3.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 text-sm flex items-center gap-2.5 shadow-sm">
                        <Building2 size={18} className="text-primary/60" /> {currentDept.name}
                      </div>
                    </div>

                    {/* Chọn Nhóm Danh Mục */}
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Nhóm danh mục</label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {PROCEDURE_CATEGORIES.map(cat => {
                          const isSelected = selectedCategory === cat;
                          const count = filteredProcedures.filter(p => p.deptId === currentDept.id && (p.category || 'Lâm sàng') === cat).length;
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => {
                                setSelectedCategory(cat);
                                // If current selected procedure doesn't belong to this category, reset procedure
                                if (currentProc && (currentProc.category || 'Lâm sàng') !== cat) {
                                  setFormData(prev => ({
                                    ...prev,
                                    procedureId: '',
                                    staffId: '',
                                    assistant1Id: '',
                                    assistant2Id: '',
                                    assignedMachineId: '',
                                    machineShiftId: undefined,
                                    selectedDurationOptionId: 'default',
                                    mainBusyStart: undefined,
                                    mainBusyEnd: undefined,
                                    asst1BusyStart: undefined,
                                    asst1BusyEnd: undefined,
                                    asst2BusyStart: undefined,
                                    asst2BusyEnd: undefined
                                  }));
                                }
                              }}
                              className={`py-1.5 px-2 rounded-xl font-bold text-xs transition-all flex flex-col items-center justify-center gap-0.5 border-2 ${
                                isSelected
                                  ? cat === 'Lâm sàng' ? 'bg-blue-50 border-blue-600 text-blue-700 shadow-sm'
                                  : cat === 'Cận lâm sàng' ? 'bg-purple-50 border-purple-600 text-purple-700 shadow-sm'
                                  : cat === 'Hành chính' ? 'bg-amber-50 border-amber-600 text-amber-700 shadow-sm'
                                  : 'bg-slate-100 border-slate-700 text-slate-800 shadow-sm'
                                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-1">
                                {isSelected && <Check size={12} strokeWidth={3} className="shrink-0" />}
                                <span className="truncate">{cat}</span>
                              </div>
                              <span className={`text-[10px] font-normal ${isSelected ? 'opacity-90 font-bold' : 'text-slate-400'}`}>
                                ({count})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between items-center ml-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Tên lịch trình ({selectedCategory})</label>
                        <span className="text-[10px] font-bold text-slate-400">
                          {filteredProcedures.filter(p => p.deptId === currentDept.id && (p.category || 'Lâm sàng') === selectedCategory).length} lịch trình
                        </span>
                      </div>
                      <div className="relative" ref={procDropdownRef}>
                        <button
                          type="button"
                          onClick={() => setIsProcDropdownOpen(!isProcDropdownOpen)}
                          className={`w-full py-2 px-3.5 border rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-sm transition-all hover:border-slate-300 flex items-center justify-between shadow-sm ${currentProc && currentProc.deptId === currentDept.id ? 'border-blue-500 shadow-sm shadow-blue-100' : 'border-slate-200'}`}
                        >
                          <div className="flex items-center gap-2">
                            {currentProc ? (
                              <>
                                <div className="w-5 h-5 rounded flex items-center justify-center text-[10px] font-black bg-primary/10 text-primary">{getAbbreviation(currentProc.name)}</div>
                                <span>{currentProc.name}</span>
                              </>
                            ) : (
                              <span className="text-slate-400">-- Chọn lịch trình nhóm {selectedCategory} --</span>
                            )}
                          </div>
                          <ChevronDown size={18} className={`text-slate-400 transition-transform ${isProcDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>

                        <AnimatePresence>
                          {isProcDropdownOpen && (
                            <motion.div
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 10 }}
                              className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-slate-200 z-[100] overflow-hidden flex flex-col max-h-[360px]"
                            >
                              <div className="p-3 border-b border-slate-100 bg-slate-50/90 backdrop-blur-sm shrink-0 z-10">
                                <div className="relative">
                                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                                  <input
                                    autoFocus
                                    className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-primary transition-all shadow-sm"
                                    placeholder={`Tìm lịch trình trong ${selectedCategory}...`}
                                    value={procSearchTerm}
                                    onChange={e => setProcSearchTerm(e.target.value)}
                                  />
                                </div>
                              </div>
                              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin p-2 space-y-1.5 pb-10">
                                {(() => {
                                  const matchingProcs = filteredProcedures.filter(p => 
                                    p.deptId === currentDept.id && 
                                    (p.category || 'Lâm sàng') === selectedCategory && 
                                    p.name.toLowerCase().includes(procSearchTerm.toLowerCase())
                                  );

                                  if (matchingProcs.length === 0) {
                                    return (
                                      <div className="p-8 text-center text-slate-400 italic text-xs font-bold">
                                        Không tìm thấy lịch trình nào thuộc nhóm {selectedCategory}
                                      </div>
                                    );
                                  }

                                  return matchingProcs.map(p => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => {
                                        if (formData.procedureId !== p.id) {
                                          const defaultOpt = p.durationOptions?.find(o => o.isDefault && !o.isDeleted) || p.durationOptions?.find(o => !o.isDeleted) || p.durationOptions?.[0];
                                          const dur = defaultOpt ? defaultOpt.durationMinutes : (p.durationMinutes || 25);
                                          const newEndTime = formData.startTime ? addMinutesToTime(formData.startTime, dur) : formData.endTime;
                                          const a1End = defaultOpt ? (defaultOpt.asst1BusyEnd ?? 0) : (p.asst1BusyEnd ?? p.assistant1BusyMinutes ?? 0);
                                          const a2End = defaultOpt ? (defaultOpt.asst2BusyEnd ?? 0) : (p.asst2BusyEnd ?? p.assistant2BusyMinutes ?? 0);

                                          setFormData({
                                            ...formData,
                                            procedureId: p.id,
                                            staffId: "",
                                            assistant1Id: "",
                                            assistant2Id: "",
                                            assignedMachineId: "",
                                            machineShiftId: undefined,
                                            endTime: newEndTime,
                                            selectedDurationOptionId: defaultOpt ? defaultOpt.id : "default",
                                            allowSameAssistant: defaultOpt ? (defaultOpt.allowSameAssistant ?? false) : (p.allowSameAssistant ?? false),
                                            mainBusyStart: defaultOpt ? (defaultOpt.mainBusyStart ?? 0) : (p.mainBusyStart ?? 0),
                                            mainBusyEnd: defaultOpt ? (defaultOpt.mainBusyEnd ?? defaultOpt.durationMinutes) : (p.mainBusyEnd ?? p.busyMinutes ?? dur),
                                            asst1BusyStart: defaultOpt ? (defaultOpt.asst1BusyStart ?? 0) : (p.asst1BusyStart ?? 0),
                                            asst1BusyEnd: defaultOpt ? (defaultOpt.asst1BusyEnd ?? 0) : (p.asst1BusyEnd ?? p.assistant1BusyMinutes ?? 0),
                                            asst2BusyStart: defaultOpt ? (defaultOpt.asst2BusyStart ?? 0) : (p.asst2BusyStart ?? 0),
                                            asst2BusyEnd: defaultOpt ? (defaultOpt.asst2BusyEnd ?? 0) : (p.asst2BusyEnd ?? p.assistant2BusyMinutes ?? 0),
                                            restMinutes: defaultOpt ? (defaultOpt.restMinutes ?? 0) : (p.restMinutes ?? 0),
                                            needsAssistant1: a1End > 0,
                                            needsAssistant2: a2End > 0,
                                          });
                                          setHasManuallySelectedEndTime(false);
                                        }
                                        setIsProcDropdownOpen(false);
                                        setProcSearchTerm('');
                                      }}
                                      className={`w-full p-3 rounded-xl text-left hover:bg-slate-50 flex items-center gap-3 transition-all ${formData.procedureId === p.id ? 'bg-primary/5 text-primary border border-primary/20' : 'text-slate-700 hover:border hover:border-slate-100'}`}
                                    >
                                      <div className={`p-2 rounded-lg flex items-center justify-center text-[10px] font-black w-8 h-8 shrink-0 ${formData.procedureId === p.id ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-slate-500'}`}>
                                        {getAbbreviation(p.name)}
                                      </div>
                                      <span className="text-sm font-bold truncate">{p.name}</span>
                                    </button>
                                  ));
                                })()}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </div>

                  {/* --- PHƯƠNG ÁN LỰA CHỌN THỜI LƯỢNG --- */}
                  {currentProc && currentProc.durationOptions && currentProc.durationOptions.some(opt => !opt.isDefault && opt.name.toLowerCase() !== 'mặc định' && opt.id !== 'default') && (
                    <motion.div
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-1.5 mt-1.5 p-2.5 bg-slate-50/70 rounded-xl border border-slate-200/80 overflow-hidden"
                    >
                      <div className="flex justify-between items-center pb-0.5">
                        <label className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                          <Clock size={14} className="text-indigo-500" />
                          Thời lượng
                        </label>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                        {/* Option Mặc định */}
                        {(() => {
                          const defaultOpt = currentProc.durationOptions?.find(o => o.isDefault && !o.isDeleted) || currentProc.durationOptions?.find(o => !o.isDeleted);
                          const isDefaultSelected = !formData.selectedDurationOptionId || 
                            formData.selectedDurationOptionId === 'default' || 
                            (defaultOpt && formData.selectedDurationOptionId === defaultOpt.id);
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                const dur = defaultOpt ? defaultOpt.durationMinutes : currentProc.durationMinutes;
                                const a1End = defaultOpt ? (defaultOpt.asst1BusyEnd ?? 0) : (currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes ?? 0);
                                const a2End = defaultOpt ? (defaultOpt.asst2BusyEnd ?? 0) : (currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes ?? 0);
                                setFormData(prev => {
                                  const baseEnd = prev.startTime ? addMinutesToTime(prev.startTime, dur) : '08:00';
                                  return {
                                    ...prev,
                                    endTime: baseEnd,
                                    mainBusyStart: defaultOpt ? defaultOpt.mainBusyStart : currentProc.mainBusyStart,
                                    mainBusyEnd: defaultOpt ? defaultOpt.mainBusyEnd : (currentProc.mainBusyEnd ?? currentProc.busyMinutes ?? currentProc.durationMinutes),
                                    asst1BusyStart: defaultOpt ? defaultOpt.asst1BusyStart : currentProc.asst1BusyStart,
                                    asst1BusyEnd: defaultOpt ? defaultOpt.asst1BusyEnd : (currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes),
                                    asst2BusyStart: defaultOpt ? defaultOpt.asst2BusyStart : currentProc.asst2BusyStart,
                                    asst2BusyEnd: defaultOpt ? defaultOpt.asst2BusyEnd : (currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes),
                                    restMinutes: defaultOpt ? defaultOpt.restMinutes : currentProc.restMinutes,
                                    allowSameAssistant: defaultOpt ? defaultOpt.allowSameAssistant : currentProc.allowSameAssistant,
                                    needsAssistant1: a1End > 0,
                                    needsAssistant2: a2End > 0,
                                    selectedDurationOptionId: defaultOpt ? defaultOpt.id : 'default'
                                  };
                                });
                                setHasManuallySelectedEndTime(false);
                              }}
                              className={`p-2 text-left border-2 rounded-xl flex flex-col justify-between transition-all duration-200 active:scale-[0.98] cursor-pointer min-h-[58px] shadow-sm ${
                                isDefaultSelected 
                                  ? 'bg-indigo-50/90 border-indigo-600 text-indigo-950 shadow-md shadow-indigo-100/50' 
                                  : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800 hover:border-indigo-300'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2 w-full">
                                <span className="font-black text-[15px] leading-tight whitespace-normal break-words text-slate-900">
                                  Mặc định
                                </span>
                                <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                                  isDefaultSelected ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-350'
                                }`}>
                                  {isDefaultSelected && <Check size={10} strokeWidth={4} />}
                                </div>
                              </div>
                              <span className={`text-sm font-black font-mono px-2 py-0.5 rounded-lg inline-flex items-center gap-1 mt-1 w-fit ${
                                isDefaultSelected ? 'bg-indigo-100 text-indigo-900' : 'bg-slate-100 text-slate-700'
                              }`}>
                                <Clock size={12} /> {currentProc.durationMinutes} phút
                              </span>
                            </button>
                          );
                        })()}

                        {/* Các option tùy biến thêm */}
                        {currentProc.durationOptions
                          .filter(opt => !opt.isDefault && opt.name.toLowerCase() !== 'mặc định' && opt.id !== 'default' && (!opt.isDeleted || formData.selectedDurationOptionId === opt.id))
                          .map((opt) => {
                            const isSelected = formData.selectedDurationOptionId === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setFormData(prev => {
                                    const baseEnd = prev.startTime ? addMinutesToTime(prev.startTime, opt.durationMinutes) : '08:00';
                                    return {
                                      ...prev,
                                      endTime: baseEnd,
                                      mainBusyStart: opt.mainBusyStart,
                                      mainBusyEnd: opt.mainBusyEnd,
                                      asst1BusyStart: opt.asst1BusyStart,
                                      asst1BusyEnd: opt.asst1BusyEnd,
                                      asst2BusyStart: opt.asst2BusyStart,
                                      asst2BusyEnd: opt.asst2BusyEnd,
                                      allowSameAssistant: opt.allowSameAssistant,
                                      needsAssistant1: (opt.asst1BusyEnd ?? 0) > 0,
                                      needsAssistant2: (opt.asst2BusyEnd ?? 0) > 0,
                                      selectedDurationOptionId: opt.id
                                    };
                                  });
                                  setHasManuallySelectedEndTime(false);
                                }}
                                className={`p-2 text-left border-2 rounded-xl flex flex-col justify-between transition-all duration-200 active:scale-[0.98] cursor-pointer min-h-[58px] shadow-sm ${
                                  isSelected 
                                    ? 'bg-indigo-50/90 border-indigo-600 text-indigo-950 shadow-md shadow-indigo-100/50' 
                                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800 hover:border-indigo-300'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2 w-full">
                                  <span className="font-black text-[15px] uppercase leading-tight whitespace-normal break-words text-slate-900">
                                    {opt.name}
                                  </span>
                                  <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                                    isSelected ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-350'
                                  }`}>
                                    {isSelected && <Check size={10} strokeWidth={4} />}
                                  </div>
                                </div>
                                <span className={`text-sm font-black font-mono px-2 py-0.5 rounded-lg inline-flex items-center gap-1 mt-1 w-fit ${
                                  isSelected ? 'bg-indigo-100 text-indigo-900' : 'bg-slate-100 text-slate-700'
                                }`}>
                                  <Clock size={12} /> {opt.durationMinutes} phút
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    </motion.div>
                  )}

                  {/* Nhóm 2: Đội ngũ thực hiện */}
                  <div className="pt-2.5 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Đội ngũ thực hiện</h4>
                      <div className="h-px flex-1 bg-slate-100 ml-4"></div>
                    </div>
                    
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                          <Stethoscope size={14} className="text-primary" /> Người thực hiện chính
                        </label>
                        <div className="relative group">
                          <select 
                            required 
                            className="w-full py-1.5 px-3.5 pr-10 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-sm disabled:bg-slate-50 transition-all hover:border-slate-300 appearance-none shadow-sm" 
                            value={formData.staffId || ''} 
                            onChange={e => setFormData({ ...formData, staffId: e.target.value })} 
                            disabled={!formData.procedureId || !!lockedStaff?.staffId || isMachineShiftRequired}
                          >
                            <option value="">-- Chọn nhân sự --</option>
                            {sortedEligibleStaff.map(s => {
                              const hasNoConflict = mainStaffStatusMap.get(s.id);
                              const isResigned = formData.date && isStaffResignedOnDate(s, formData.date);
                              let label = `${s.name} (${getRoleShortLabel(s.role)})${isResigned ? ' (Đã nghỉ việc)' : hasNoConflict ? ' (Gợi ý)' : ''}`;
                              return <option key={s.id} value={s.id}>{label}</option>;
                            })}
                          </select>
                          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none group-hover:text-primary transition-colors">
                            <Stethoscope size={18} />
                          </div>
                          {(lockedStaff?.staffId || isMachineShiftRequired) && (
                            <div className="absolute right-10 top-1/2 -translate-y-1/2 bg-amber-100 text-amber-700 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-tight border border-amber-200">Đã khóa</div>
                          )}
                        </div>
                        {renderFieldWarnings(['người thực hiện', 'staff', 'nhân sự chính', 'ns chính'])}
                      </div>

                      {currentProc && (needsAssistant1 || needsAssistant2) && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2 }}
                          className="grid grid-cols-2 gap-3 overflow-hidden mt-1.5"
                        >
                          {needsAssistant1 && (
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                                <User size={14} className="text-primary" /> Người phụ 1
                              </label>
                              <div className="relative group">
                                <select 
                                  className="w-full py-1.5 px-3.5 pr-10 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-sm disabled:bg-slate-50 transition-all hover:border-slate-300 appearance-none shadow-sm" 
                                  value={formData.assistant1Id || ''} 
                                  onChange={e => {
                                    const val = e.target.value;
                                    setFormData(prev => ({
                                      ...prev,
                                      assistant1Id: val,
                                      ...(allowSameAsst ? { assistant2Id: val } : {})
                                    }));
                                  }} 
                                  disabled={!formData.procedureId || isMachineShiftRequired}
                                >
                                  <option value="">-- Chọn người phụ 1 --</option>
                                  {sortedAssistants1.map(s => {
                                    const hasNoConflict = assistant1StatusMap.get(s.id);
                                    const isResigned = formData.date && isStaffResignedOnDate(s, formData.date);
                                    let label = `${s.name} (${getRoleShortLabel(s.role)})${isResigned ? ' (Đã nghỉ việc)' : hasNoConflict ? ' (Gợi ý)' : ''}`;
                                    return <option key={s.id} value={s.id}>{label}</option>;
                                  })}
                                </select>
                                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none group-hover:text-primary transition-colors">
                                  <User size={18} />
                                </div>
                                {isMachineShiftRequired && (
                                  <div className="absolute right-10 top-1/2 -translate-y-1/2 bg-amber-100 text-amber-700 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-tight border border-amber-200">Đã khóa</div>
                                )}
                              </div>
                              {needsAssistant2 && (
                                <div className="pt-0.5">
                                  <label 
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100/80 px-2 py-0.5 rounded-lg border border-amber-200/80 cursor-pointer select-none transition-colors"
                                    title="Cho phép người phụ 1 kiêm nhiệm luôn người phụ 2"
                                  >
                                    <input 
                                      type="checkbox" 
                                      checked={!!allowSameAsst} 
                                      onChange={e => {
                                        const checked = e.target.checked;
                                        setFormData(prev => ({
                                          ...prev,
                                          allowSameAssistant: checked,
                                          assistant2Id: checked && prev.assistant1Id ? prev.assistant1Id : (checked ? '' : prev.assistant2Id)
                                        }));
                                      }} 
                                      className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 border-amber-300 cursor-pointer"
                                    />
                                    <Link2 size={13} className={allowSameAsst ? "text-amber-600" : "text-slate-400"} />
                                    <span>Kiêm phụ 2</span>
                                  </label>
                                </div>
                              )}
                                {renderFieldWarnings(['người phụ 1', 'phụ 1', 'assistant 1', 'phụ 1 & 2'])}
                            </div>
                          )}
                          {needsAssistant2 && (
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center justify-between">
                                <span className="flex items-center gap-1.5"><User size={14} className="text-primary" /> Người phụ 2</span>
                                {allowSameAsst && <span className="text-amber-600 font-bold lowercase tracking-normal text-[11px]">(Đồng bộ Phụ 1)</span>}
                              </label>
                              <div className="relative group">
                                <select 
                                  className={`w-full py-1.5 px-3.5 pr-10 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-sm disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed transition-all hover:border-slate-300 appearance-none shadow-sm ${allowSameAsst ? 'bg-amber-50/50 border-amber-200' : ''}`}
                                  value={allowSameAsst ? (formData.assistant1Id || '') : (formData.assistant2Id || '')} 
                                  onChange={e => setFormData({ ...formData, assistant2Id: e.target.value })} 
                                  disabled={!formData.procedureId || isMachineShiftRequired || allowSameAsst}
                                >
                                  <option value="">{allowSameAsst ? '-- Tự động đồng bộ Người phụ 1 --' : '-- Chọn người phụ 2 --'}</option>
                                  {sortedAssistants2.map(s => {
                                    const hasNoConflict = assistant2StatusMap.get(s.id);
                                    const isResigned = formData.date && isStaffResignedOnDate(s, formData.date);
                                    let label = `${s.name} (${getRoleShortLabel(s.role)})${isResigned ? ' (Đã nghỉ việc)' : hasNoConflict ? ' (Gợi ý)' : ''}`;
                                    return <option key={s.id} value={s.id}>{label}</option>;
                                  })}
                                </select>
                                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none group-hover:text-primary transition-colors">
                                  <User size={18} />
                                </div>
                                {allowSameAsst ? (
                                  <div className="absolute right-10 top-1/2 -translate-y-1/2 bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md text-[9px] font-black tracking-tight border border-amber-300">Đồng bộ Phụ 1 (Khóa)</div>
                                ) : isMachineShiftRequired ? (
                                  <div className="absolute right-10 top-1/2 -translate-y-1/2 bg-amber-100 text-amber-700 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-tight border border-amber-200">Đã khóa</div>
                                ) : null}
                              </div>
                              {renderFieldWarnings(['người phụ 2', 'phụ 2', 'assistant 2', 'phụ 1 & 2'])}
                            </div>
                          )}
                        </motion.div>
                      )}
                    </div>
                  </div>

                </div>
              </div>

              {/* CỘT 3: THỜI GIAN THỰC HIỆN */}
              <div className="flex flex-col overflow-hidden bg-slate-50/50">
                <div className="px-5 py-2.5 border-b border-slate-100 bg-white/50 backdrop-blur-sm">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <Clock size={16} className="text-primary" /> Thời gian thực hiện
                  </h3>
                </div>
                <div className="px-5 py-2.5 space-y-2 overflow-y-auto flex-1 scrollbar-thin scroll-smooth">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Ngày thực hiện</label>
                    <DateInput 
                      className="w-full py-1.5 px-3.5 border border-slate-200 rounded-xl bg-white font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm shadow-sm transition-all hover:border-slate-300" 
                      value={formData.date} 
                      onChange={val => setFormData({ ...formData, date: val })} 
                    />
                  </div>

                  {/* Khung giờ trống */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                      <Zap size={15} className="text-emerald-500" /> {isMachineShiftRequired ? 'Ca máy trống gợi ý' : 'Khung giờ trống gợi ý'}
                    </label>
                    <div className="p-2.5 bg-white border border-emerald-100 rounded-xl shadow-sm min-h-[46px] max-h-[280px] overflow-y-auto scrollbar-thin">
                      <AnimatePresence mode="wait">
                        {!hasAnyStaff ? (
                          <motion.p
                            key="select-staff"
                            initial={{ opacity: 0, y: 5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -5 }}
                            transition={{ duration: 0.15 }}
                            className="text-xs text-amber-600 font-medium italic flex items-center gap-2 py-1.5"
                          >
                            <Info size={14} /> Chọn nhân sự để xem gợi ý...
                          </motion.p>
                        ) : (isMachineShiftRequired ? availableShifts : availableTimeBlocks).length > 0 ? (
                          <motion.div
                            key="avail-times"
                            initial={{ opacity: 0, y: 5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -5 }}
                            transition={{ duration: 0.15 }}
                            className="flex flex-wrap gap-1.5"
                          >
                            {isMachineShiftRequired ? (
                              availableShifts.map((shift) => {
                                const conflicts = getShiftConflicts(shift);
                                const shiftAppts = appointments.filter(a => a.machineShiftId === shift.id && a.id !== formData.id);
                                const capacity = currentProc?.machineCapacity || 1;
                                const remainingSlots = capacity - shiftAppts.length;
                                const isFull = remainingSlots <= 0;
                                const isPatientBusy = patientBusyAppointmentsOnDate.some(a => 
                                  (a.startTime < shift.endTime && shift.startTime < a.endTime)
                                );
                                const isSelected = formData.machineShiftId === shift.id;
                                const hasStaffConflicts = conflicts.length > 0;
                                const isShiftBeforeAdmission = selectedPatient?.admissionDate ? (() => {
                                  const admDateStr = getLocalDateString(selectedPatient.admissionDate);
                                  if (shift.date < admDateStr) return true;
                                  if (shift.date === admDateStr) {
                                    const admMin = getLocalTimeMinutes(selectedPatient.admissionDate);
                                    return admMin !== null && timeStringToMinutes(shift.startTime) < admMin;
                                  }
                                  return false;
                                })() : false;
                                const isValid = !isFull && !isPatientBusy && !hasStaffConflicts && !isShiftBeforeAdmission;

                                return (
                                  <button 
                                    key={shift.id} 
                                    type="button" 
                                    onClick={() => {
                                      setFormData(prev => ({ 
                                        ...prev, 
                                        machineShiftId: shift.id,
                                        assignedMachineId: shift.machineId,
                                        startTime: shift.startTime, 
                                        endTime: shift.endTime,
                                        staffId: shift.staffId,
                                        assistant1Id: shift.assistant1Id || undefined,
                                        assistant2Id: shift.assistant2Id || undefined
                                      }));
                                      setHasManuallySelectedShift(true);
                                    }} 
                                    className={`px-2.5 py-1 min-w-[65px] border rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 flex flex-col items-center gap-0.5 ${
                                      isSelected 
                                        ? 'bg-primary border-primary text-white ring-2 ring-primary/20' 
                                        : isValid 
                                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-600 hover:text-white hover:border-emerald-600'
                                          : 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-600 hover:text-white hover:border-amber-600'
                                    }`}
                                  >
                                    <span>{shift.startTime}</span>
                                    <span className="text-[8px] font-black opacity-70 uppercase tracking-tighter">
                                      {isFull ? 'ĐẦY' : isPatientBusy ? 'BN BẬN' : hasStaffConflicts ? 'LỖI NV' : `TRỐNG ${remainingSlots}`}
                                    </span>
                                  </button>
                                );
                              })
                            ) : (
                              availableTimeBlocks.map((block, idx) => {
                                const startMin = formData.startTime ? timeStringToMinutes(formData.startTime) : -1;
                                const endMin = formData.endTime ? timeStringToMinutes(formData.endTime) : -1;
                                const bStartMin = timeStringToMinutes(block.start);
                                const bEndMin = timeStringToMinutes(block.end);
                                const isSelected = isCurrentTimeValid && startMin >= bStartMin && endMin <= bEndMin && startMin < endMin;

                                return (
                                  <button 
                                    key={idx} 
                                    type="button" 
                                    onClick={() => {
                                      const optId = formData.selectedDurationOptionId;
                                      let selectedOpt = currentProc?.durationOptions?.find(o => o.id === optId);
                                      if (!selectedOpt && (!optId || optId === 'default')) {
                                        selectedOpt = currentProc?.durationOptions?.find(o => o.isDefault);
                                      }
                                      const duration = selectedOpt ? selectedOpt.durationMinutes : (currentProc?.durationMinutes || 25);
                                      const calcEnd = addMinutesToTime(block.start, duration);
                                      setFormData(prev => ({ 
                                        ...prev, 
                                        startTime: block.start, 
                                        endTime: calcEnd 
                                      }));
                                      setHasManuallySelectedTime(true);
                                      setHasManuallySelectedEndTime(false);
                                    }} 
                                    className={`px-2 py-1 border rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 ${
                                      isSelected 
                                        ? 'bg-primary border-primary text-white ring-2 ring-primary/20' 
                                        : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-600 hover:text-white hover:border-emerald-600'
                                    }`}
                                  >
                                    {block.start} - {block.end}
                                  </button>
                                );
                              })
                            )}
                          </motion.div>
                        ) : (
                          <motion.p
                            key="no-time-slots"
                            initial={{ opacity: 0, y: 5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -5 }}
                            transition={{ duration: 0.15 }}
                            className="text-xs text-rose-500 font-medium italic flex items-center gap-2"
                          >
                            <AlertTriangle size={14} /> Không có khung giờ trống phù hợp.
                          </motion.p>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  {/* Máy thực hiện */}
                  {currentProc?.requireMachine && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                        <Monitor size={14} className="text-primary" /> Máy thực hiện
                      </label>
                      <div className="relative group">
                        <select 
                          className="w-full py-1.5 px-3.5 pr-10 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-sm transition-all hover:border-slate-300 appearance-none shadow-sm disabled:bg-slate-50 relative z-10" 
                          value={formData.assignedMachineId || ''} 
                          onChange={e => setFormData({ ...formData, assignedMachineId: e.target.value })}
                          disabled={isMachineShiftRequired}
                        >
                          <option value="">-- Chọn máy --</option>
                          {formData.procedureId && availableMachines.length > 0 ? (
                            availableMachines.map(m => {
                              let label = m.code;
                              if (m.isSuggested) label += ` - Gợi ý phù hợp`;
                              if (m.isFull) label += ` (Kín lịch)`;
                              return <option key={m.code} value={m.code} disabled={m.isFull}>{label}</option>;
                            })
                          ) : formData.procedureId ? (
                            <option value="" disabled>Không có máy cho lịch trình này</option>
                          ) : (
                            <option value="" disabled>Vui lòng chọn lịch trình trước</option>
                          )}
                        </select>
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none group-hover:text-primary transition-colors z-20">
                          <Monitor size={18} />
                        </div>
                        {isMachineShiftRequired && (
                          <div className="absolute right-10 top-1/2 -translate-y-1/2 bg-amber-100 text-amber-700 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-tight border border-amber-200 z-20">Theo ca máy</div>
                        )}
                      </div>
                      {formData.procedureId && currentProc?.requireMachine && availableMachines.length > 0 && availableMachines.every(m => m.isFull) && (
                        <motion.div
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="mt-1 flex items-center gap-1.5 text-[10px] font-bold text-rose-600 uppercase tracking-tight bg-rose-50 p-2 rounded-lg border border-rose-100 overflow-hidden"
                        >
                           <AlertTriangle size={14} className="text-rose-500" /> Tất cả máy thực hiện đều đã đầy hoặc không phù hợp khung giờ đã chọn.
                        </motion.div>
                      )}
                    </div>
                  )}

                  {/* Ca máy */}
                  {isMachineShiftRequired && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                        <Monitor size={15} className="text-indigo-500" /> Ca làm việc của máy
                      </label>
                      <div className="p-2.5 bg-white border border-indigo-100 rounded-xl shadow-sm flex items-center justify-between">
                        <div className="flex flex-col gap-0.5">
                          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">Trạng thái ca</p>
                          <div className="flex items-center gap-2">
                            {formData.machineShiftId ? (
                              <>
                                <CheckCircle2 size={12} className="text-emerald-500" />
                                <span className="text-xs font-bold text-slate-700">
                                  Máy {formData.assignedMachineId}: {formData.startTime} - {formData.endTime}
                                </span>
                              </>
                            ) : (
                              <>
                                <Info size={12} className="text-amber-500" />
                                <span className="text-xs font-bold text-amber-600 italic">Chưa chọn ca máy</span>
                              </>
                            )}
                          </div>
                        </div>
                        <button 
                          type="button"
                          onClick={() => setIsShiftModalOpen(true)}
                          className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-md shadow-indigo-100 flex items-center gap-1.5"
                        >
                          <Monitor size={13} /> Quản lý ca máy
                        </button>
                      </div>
                    </div>
                  )}

                  {!isMachineShiftRequired && formData.assignedMachineId && selectedMachineActiveSlots.length > 0 && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                        <Monitor size={15} className="text-indigo-500" /> Ca làm việc của máy
                      </label>
                      <div className="p-2.5 bg-white border border-indigo-100 rounded-xl shadow-sm">
                        <div className="flex flex-wrap gap-1.5">
                          {selectedMachineActiveSlots.map((slot, idx) => {
                            const isFull = slot.count >= (currentProc?.machineCapacity || 1);
                            const isSelected = formData.startTime + ' - ' + formData.endTime === slot.time;
                            return (
                              <button 
                                key={idx} 
                                type="button" 
                                disabled={isFull} 
                                onClick={() => {
                                  const [start, end] = slot.time.split(' - ');
                                  const existingAppt = appointments.find(a => a.date === formData.date && a.assignedMachineId === formData.assignedMachineId && a.startTime === start && a.endTime === end && a.id !== formData.id);
                                  setFormData(prev => ({ ...prev, startTime: start, endTime: end, ...(existingAppt ? { staffId: existingAppt.staffId } : {}) }));
                                  setHasManuallySelectedTime(true);
                                }} 
                                className={`px-2.5 py-1 border rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 ${isSelected ? 'bg-indigo-600 border-indigo-600 text-white' : isFull ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed' : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-600 hover:text-white hover:border-indigo-600'}`}
                              >
                                {slot.time} <span className="opacity-60 ml-1">({slot.count}/{currentProc?.machineCapacity})</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Giờ bắt đầu</label>
                      <TimeInput 
                        className={`w-full py-1.5 px-3.5 border border-slate-200 rounded-xl bg-white font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm shadow-sm transition-all hover:border-slate-300 ${isMachineShiftRequired ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`} 
                        value={formData.startTime} 
                        onChange={val => {
                          if (!isMachineShiftRequired) {
                            setFormData({ ...formData, startTime: val });
                            setHasManuallySelectedTime(true);
                            setHasManuallySelectedEndTime(false);
                          }
                        }} 
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Giờ kết thúc</label>
                      <TimeInput 
                        className={`w-full py-1.5 px-3.5 border border-slate-200 rounded-xl bg-white font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm shadow-sm transition-all hover:border-slate-300 ${isMachineShiftRequired ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`} 
                        value={formData.endTime} 
                        onChange={val => {
                          if (!isMachineShiftRequired) {
                            setFormData({ ...formData, endTime: val });
                            setHasManuallySelectedTime(true);
                            setHasManuallySelectedEndTime(true);
                          }
                        }} 
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Thời gian nghỉ sau TT (phút)</label>
                    <input 
                      type="number" 
                      className="w-full py-1.5 px-3.5 border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-sm shadow-sm transition-all hover:border-slate-300" 
                      value={formData.restMinutes ?? currentProc?.restMinutes ?? 0} 
                      onChange={e => setFormData({...formData, restMinutes: Number(e.target.value)})} 
                    />
                  </div>

                  {currentProc && (
                    <div className="space-y-1.5 pt-1.5 border-t border-slate-100">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Thời gian bận nhân sự (phút)</label>
                        <div className="h-px flex-1 bg-slate-100 ml-4"></div>
                      </div>
                      
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-[80px] shrink-0 space-y-0.5">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">CHÍNH:</span>
                            {formData.startTime && (
                              <p className="text-[10px] font-bold text-primary uppercase whitespace-nowrap bg-primary/10 px-1.5 py-0.5 rounded leading-none text-center">
                                {addMinutesToTime(formData.startTime, formData.mainBusyStart ?? currentProc.mainBusyStart ?? 0)} - {addMinutesToTime(formData.startTime, formData.mainBusyEnd ?? currentProc.mainBusyEnd ?? currentProc.busyMinutes ?? currentProc.durationMinutes)}
                              </p>
                            )}
                          </div>
                          <div className="flex-1 flex gap-2">
                            <div className="flex-1 space-y-0.5">
                              <p className="text-[9px] font-bold text-slate-400 uppercase ml-0.5">Từ (phút)</p>
                              <input type="number" className="w-full py-0.5 px-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none shadow-sm transition-all hover:border-slate-300" placeholder="0" value={formData.mainBusyStart ?? currentProc.mainBusyStart ?? 0} onChange={e => setFormData({...formData, mainBusyStart: Number(e.target.value)})} />
                            </div>
                            <div className="flex-1 space-y-0.5">
                              <p className="text-[9px] font-bold text-slate-400 uppercase ml-0.5">Đến (phút)</p>
                              <input type="number" className="w-full py-0.5 px-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none shadow-sm transition-all hover:border-slate-300" placeholder="30" value={formData.mainBusyEnd ?? currentProc.mainBusyEnd ?? currentProc.busyMinutes ?? currentProc.durationMinutes} onChange={e => setFormData({...formData, mainBusyEnd: Number(e.target.value)})} />
                            </div>
                          </div>
                        </div>
                        {needsAssistant1 && (
                          <div className="flex items-center gap-2.5">
                            <div className="w-[80px] shrink-0 space-y-0.5">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">PHỤ 1:</span>
                              {formData.startTime && (
                                <p className="text-[10px] font-bold text-indigo-600 uppercase whitespace-nowrap bg-indigo-50 px-1.5 py-0.5 rounded leading-none text-center">
                                  {addMinutesToTime(formData.startTime, formData.asst1BusyStart ?? currentProc.asst1BusyStart ?? 0)} - {addMinutesToTime(formData.startTime, formData.asst1BusyEnd ?? currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes ?? 0)}
                                </p>
                              )}
                            </div>
                            <div className="flex-1 flex gap-2">
                              <div className="flex-1 space-y-0.5">
                                <p className="text-[9px] font-bold text-slate-400 uppercase ml-0.5">Từ (phút)</p>
                                <input type="number" className="w-full py-0.5 px-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none shadow-sm transition-all hover:border-slate-300" placeholder="0" value={formData.asst1BusyStart ?? currentProc.asst1BusyStart ?? 0} onChange={e => setFormData({...formData, asst1BusyStart: Number(e.target.value)})} />
                              </div>
                              <div className="flex-1 space-y-0.5">
                                <p className="text-[9px] font-bold text-slate-400 uppercase ml-0.5">Đến (phút)</p>
                                <input type="number" className="w-full py-0.5 px-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none shadow-sm transition-all hover:border-slate-300" placeholder="0" value={formData.asst1BusyEnd ?? currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes ?? 0} onChange={e => setFormData({...formData, asst1BusyEnd: Number(e.target.value)})} />
                              </div>
                            </div>
                          </div>
                        )}
                        {needsAssistant2 && (
                          <div className="flex items-center gap-2.5">
                            <div className="w-[80px] shrink-0 space-y-0.5">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">PHỤ 2:</span>
                              {formData.startTime && (
                                <p className="text-[10px] font-bold text-rose-600 uppercase whitespace-nowrap bg-rose-50 px-1.5 py-0.5 rounded leading-none text-center">
                                  {addMinutesToTime(formData.startTime, formData.asst2BusyStart ?? currentProc.asst2BusyStart ?? 0)} - {addMinutesToTime(formData.startTime, formData.asst2BusyEnd ?? currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes ?? 0)}
                                </p>
                              )}
                            </div>
                            <div className="flex-1 flex gap-2">
                              <div className="flex-1 space-y-0.5">
                                <p className="text-[9px] font-bold text-slate-400 uppercase ml-0.5">Từ (phút)</p>
                                <input type="number" className="w-full py-0.5 px-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none shadow-sm transition-all hover:border-slate-300" placeholder="0" value={formData.asst2BusyStart ?? currentProc.asst2BusyStart ?? 0} onChange={e => setFormData({...formData, asst2BusyStart: Number(e.target.value)})} />
                              </div>
                              <div className="flex-1 space-y-0.5">
                                <p className="text-[9px] font-bold text-slate-400 uppercase ml-0.5">Đến (phút)</p>
                                <input type="number" className="w-full py-0.5 px-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none shadow-sm transition-all hover:border-slate-300" placeholder="0" value={formData.asst2BusyEnd ?? currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes ?? 0} onChange={e => setFormData({...formData, asst2BusyEnd: Number(e.target.value)})} />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                </div>
              </div>
            </div>

            <div className="px-6 py-2.5 border-t border-slate-100 bg-white flex gap-3 justify-between items-center shrink-0 shadow-[0_-8px_30px_rgba(0,0,0,0.04)]">
              {formData.id && onDelete && hasEditPermission ? (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('Bạn có chắc chắn muốn xóa lịch trình này?')) {
                      onDelete(formData.id!);
                      onClose();
                    }
                  }}
                  className="px-4 py-2 text-rose-500 font-bold text-xs hover:text-white transition-all uppercase tracking-widest hover:bg-rose-500 border border-rose-200 hover:border-rose-500 rounded-xl flex items-center gap-1.5"
                >
                  <Trash2 size={15} /> XÓA LỊCH TRÌNH
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-3">
                <button 
                  type="button" 
                  onClick={onClose} 
                  className="px-5 py-2 text-slate-500 font-bold text-xs hover:text-slate-800 transition-all uppercase tracking-widest hover:bg-slate-50 rounded-xl"
                >
                  HỦY BỎ
                </button>
                <Button 
                  onClick={() => {
                    const finalData = { ...formData };

                    if (currentProc) {
                      const optId = finalData.selectedDurationOptionId;
                      let selectedOpt = currentProc.durationOptions?.find(o => o.id === optId);
                      if (!selectedOpt && (!optId || optId === 'default')) {
                        selectedOpt = currentProc.durationOptions?.find(o => o.isDefault);
                      }

                      if (selectedOpt) {
                        finalData.selectedDurationOptionId = selectedOpt.id;
                        finalData.mainBusyStart = finalData.mainBusyStart !== undefined ? finalData.mainBusyStart : (selectedOpt.mainBusyStart ?? 0);
                        finalData.mainBusyEnd = finalData.mainBusyEnd !== undefined ? finalData.mainBusyEnd : (selectedOpt.mainBusyEnd ?? selectedOpt.durationMinutes);
                        finalData.asst1BusyStart = finalData.asst1BusyStart !== undefined ? finalData.asst1BusyStart : (selectedOpt.asst1BusyStart ?? 0);
                        finalData.asst1BusyEnd = finalData.asst1BusyEnd !== undefined ? finalData.asst1BusyEnd : (selectedOpt.asst1BusyEnd ?? 0);
                        finalData.asst2BusyStart = finalData.asst2BusyStart !== undefined ? finalData.asst2BusyStart : (selectedOpt.asst2BusyStart ?? 0);
                        finalData.asst2BusyEnd = finalData.asst2BusyEnd !== undefined ? finalData.asst2BusyEnd : (selectedOpt.asst2BusyEnd ?? 0);
                        finalData.restMinutes = finalData.restMinutes !== undefined ? finalData.restMinutes : (selectedOpt.restMinutes ?? 0);
                        finalData.allowSameAssistant = finalData.allowSameAssistant !== undefined ? finalData.allowSameAssistant : (selectedOpt.allowSameAssistant ?? false);

                        if (finalData.startTime && !hasManuallySelectedEndTime) {
                          finalData.endTime = addMinutesToTime(finalData.startTime, selectedOpt.durationMinutes);
                        }
                      } else {
                        finalData.selectedDurationOptionId = 'default';
                        finalData.mainBusyStart = finalData.mainBusyStart !== undefined ? finalData.mainBusyStart : (currentProc.mainBusyStart ?? 0);
                        finalData.mainBusyEnd = finalData.mainBusyEnd !== undefined ? finalData.mainBusyEnd : (currentProc.mainBusyEnd ?? currentProc.busyMinutes ?? currentProc.durationMinutes);
                        finalData.asst1BusyStart = finalData.asst1BusyStart !== undefined ? finalData.asst1BusyStart : (currentProc.asst1BusyStart ?? 0);
                        finalData.asst1BusyEnd = finalData.asst1BusyEnd !== undefined ? finalData.asst1BusyEnd : (currentProc.asst1BusyEnd ?? currentProc.assistant1BusyMinutes ?? 0);
                        finalData.asst2BusyStart = finalData.asst2BusyStart !== undefined ? finalData.asst2BusyStart : (currentProc.asst2BusyStart ?? 0);
                        finalData.asst2BusyEnd = finalData.asst2BusyEnd !== undefined ? finalData.asst2BusyEnd : (currentProc.asst2BusyEnd ?? currentProc.assistant2BusyMinutes ?? 0);
                        finalData.restMinutes = finalData.restMinutes !== undefined ? finalData.restMinutes : (currentProc.restMinutes ?? 0);
                        finalData.allowSameAssistant = finalData.allowSameAssistant !== undefined ? finalData.allowSameAssistant : (currentProc.allowSameAssistant ?? false);

                        if (finalData.startTime && !hasManuallySelectedEndTime) {
                          finalData.endTime = addMinutesToTime(finalData.startTime, currentProc.durationMinutes);
                        }
                      }
                      finalData.needsAssistant1 = needsAssistant1;
                      finalData.needsAssistant2 = needsAssistant2;
                    }
                    onSave(finalData, false);
                  }} 
                  disabled={!!disabledReason} 
                  title={disabledReason || undefined}
                  className={`px-8 h-11 rounded-xl shadow-lg text-xs font-bold uppercase tracking-widest transition-all ${disabledReason ? 'opacity-50 grayscale bg-slate-200 text-slate-500 shadow-none cursor-not-allowed' : 'shadow-primary/20 hover:scale-[1.02] active:scale-[0.98]'}`}
                >
                  {formData.id ? 'Cập nhật chỉ định' : 'Xác nhận chỉ định'}
                </Button>
              </div>
            </div>
          </form>

          {isShiftModalOpen && isMachineShiftRequired && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] z-[220] flex items-center justify-center p-4">
               <motion.div 
                 initial={{ opacity: 0, scale: 0.98, y: 10 }}
                 animate={{ opacity: 1, scale: 1, y: 0 }}
                 className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh] border border-indigo-100"
               >
                 <div className="bg-indigo-600 p-5 text-white flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-3">
                       <div className="bg-white/20 p-2 rounded-xl">
                          <Monitor size={20} />
                       </div>
                       <div>
                          <h3 className="font-black text-sm uppercase tracking-widest">Quản lý ca máy</h3>
                          <p className="text-[10px] text-indigo-100 font-bold uppercase tracking-widest mt-0.5">Lịch trình: {currentProc?.name}</p>
                       </div>
                    </div>
                    <button onClick={() => setIsShiftModalOpen(false)} className="p-2 hover:bg-white/10 rounded-full transition-all">
                       <X size={20} />
                    </button>
                 </div>

                 <div className="p-6 overflow-y-auto scrollbar-thin space-y-8 bg-slate-50/50">
                    {/* Form thêm/sửa ca */}
                    <div className="space-y-4">
                       <div className="flex justify-between items-center px-1">
                          <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                             <Plus size={14} className="text-indigo-500" /> {editingShiftId ? 'Cập nhật ca trực' : 'Thêm ca trực mới'}
                          </h4>
                          <button 
                            type="button"
                            onClick={() => {
                              if (isCreatingShift) {
                                setEditingShiftId(null);
                                setIsCreatingShift(false);
                              } else {
                                setIsCreatingShift(true);
                                setEditingShiftId(null);
                                setNewShiftData({ 
                                  startTime: '07:30', 
                                  endTime: '08:00', 
                                  machineId: '', 
                                  staffId: '',
                                  assistant1Id: '',
                                  assistant2Id: ''
                                });
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all shadow-sm ${isCreatingShift ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white'}`}
                          >
                            {isCreatingShift ? 'Hủy bỏ' : 'Mở biểu mẫu'}
                          </button>
                       </div>

                       {isCreatingShift && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="p-5 bg-white border border-indigo-100 rounded-2xl shadow-sm space-y-4 overflow-hidden"
                          >
                             <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                   <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Chọn máy</label>
                                   <select 
                                     value={newShiftData.machineId} 
                                     onChange={e => setNewShiftData({...newShiftData, machineId: e.target.value})}
                                     className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                   >
                                     <option value="">-- Chọn máy --</option>
                                     {currentProc?.availableMachines?.map(m => <option key={m} value={m}>{m}</option>)}
                                   </select>
                                </div>
                                <div className="space-y-1.5">
                                   <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Nhân sự chính</label>
                                   <select 
                                     value={newShiftData.staffId} 
                                     onChange={e => setNewShiftData({...newShiftData, staffId: e.target.value})}
                                     className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                   >
                                     <option value="">-- Chọn nhân sự --</option>
                                     {eligibleStaff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                   </select>
                                </div>
                             </div>

                             <div className="grid grid-cols-2 gap-4">
                                {needsAssistant1 && (
                                  <div className="space-y-1.5">
                                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Phụ tá 1 (Tùy chọn)</label>
                                     <select 
                                       value={newShiftData.assistant1Id || ''} 
                                       onChange={e => setNewShiftData({...newShiftData, assistant1Id: e.target.value})}
                                       className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                     >
                                       <option value="">-- Chọn phụ tá 1 --</option>
                                       {eligibleAssistants.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                     </select>
                                  </div>
                                )}
                                {needsAssistant2 && (
                                  <div className="space-y-1.5">
                                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Phụ tá 2 (Tùy chọn)</label>
                                     <select 
                                       value={newShiftData.assistant2Id || ''} 
                                       onChange={e => setNewShiftData({...newShiftData, assistant2Id: e.target.value})}
                                       className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                     >
                                       <option value="">-- Chọn phụ tá 2 --</option>
                                       {eligibleAssistants.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                     </select>
                                  </div>
                                )}
                             </div>
                             <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                   <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Giờ bắt đầu</label>
                                   <input 
                                     type="time" 
                                     lang="vi-VN"
                                     value={newShiftData.startTime} 
                                     onChange={e => setNewShiftData({...newShiftData, startTime: e.target.value})}
                                     className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                   />
                                </div>
                                <div className="space-y-1.5">
                                   <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Giờ kết thúc</label>
                                   <input 
                                     type="time" 
                                     lang="vi-VN"
                                     value={newShiftData.endTime} 
                                     onChange={e => setNewShiftData({...newShiftData, endTime: e.target.value})}
                                     className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                   />
                                </div>
                             </div>
                             <button 
                               type="button"
                               onClick={editingShiftId ? handleUpdateExistingShift : handleCreateShift}
                               className="w-full py-3 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-indigo-700 shadow-lg shadow-indigo-100 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                             >
                               {editingShiftId ? <Edit2 size={16} /> : <Plus size={16} />} 
                               {editingShiftId ? 'Cập nhật thay đổi' : 'Tạo ca trực mới'}
                             </button>
                          </motion.div>
                       )}
                    </div>

                    {/* Danh sách ca máy hiện có */}
                    <div className="space-y-6">
                       <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2 px-1">
                          <CheckCircle2 size={14} className="text-emerald-500" /> Danh sách ca trực sẵn có
                       </h4>
                       
                       {Object.entries(shiftsByMachine).length > 0 ? (
                         <div className="space-y-4">
                           {Object.entries(shiftsByMachine).map(([mId, mShifts]) => (
                             <div key={mId} className="bg-white border border-slate-100 rounded-2xl p-5 space-y-4 shadow-sm">
                                <div className="flex items-center justify-between">
                                   <div className="flex items-center gap-2">
                                      <div className="w-2 h-2 rounded-full bg-indigo-500"></div>
                                      <span className="text-[10px] font-black text-slate-600 uppercase tracking-widest">Máy: {mId}</span>
                                   </div>
                                   <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest bg-slate-50 px-2 py-1 rounded-md">
                                      {mShifts.length} Ca làm việc
                                   </span>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  {mShifts.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || '')).map((shift) => {
                                    const shiftAppts = appointments.filter(a => a.machineShiftId === shift.id && a.id !== formData.id);
                                    const procCapacity = currentProc?.machineCapacity || 1;
                                    const isFull = shiftAppts.length >= procCapacity;
                                    const isSelected = formData.machineShiftId === shift.id;
                                    const isEmpty = shiftAppts.length === 0;
                                    const conflicts = getShiftConflicts(shift);
                                    
                                    // Check if patient is busy during this shift
                                    const isPatientBusy = patientBusyAppointmentsOnDate.some(a => 
                                      (a.startTime < shift.endTime && shift.startTime < a.endTime)
                                    );

                                    const isValid = !isFull && !isPatientBusy && conflicts.length === 0;

                                    return (
                                      <div key={shift.id} className="relative group/shift flex flex-col gap-2">
                                        <button 
                                          type="button" 
                                          onClick={() => {
                                            setFormData(prev => ({ 
                                              ...prev, 
                                              machineShiftId: shift.id,
                                              assignedMachineId: shift.machineId,
                                              startTime: shift.startTime, 
                                              endTime: shift.endTime,
                                              staffId: shift.staffId,
                                              assistant1Id: shift.assistant1Id || undefined,
                                              assistant2Id: shift.assistant2Id || undefined
                                            }));
                                            setHasManuallySelectedShift(true);
                                            setIsShiftModalOpen(false);
                                          }} 
                                          className={`w-full px-4 py-3 border rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 flex flex-col items-center gap-1 
                                            ${isSelected 
                                              ? 'bg-indigo-600 border-indigo-600 text-white ring-4 ring-indigo-50 z-10' 
                                              : isValid 
                                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100' 
                                                : 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                                            } 
                                            ${isFull && !isSelected ? 'opacity-60 grayscale-[0.5]' : ''}`}
                                        >
                                          <span className="text-sm tracking-tight font-black">{shift.startTime} - {shift.endTime}</span>
                                          <div className="flex items-center gap-2">
                                             <span className={`text-[9px] font-black uppercase ${isSelected ? 'text-indigo-200' : isValid ? 'text-emerald-500' : 'text-amber-500'}`}>
                                               {shiftAppts.length}/{procCapacity} Chỗ
                                             </span>
                                             {isSelected && <div className="w-1 h-1 rounded-full bg-white"></div>}
                                             {isSelected && <span className="text-[9px] font-black uppercase">Đang chọn</span>}
                                             {isPatientBusy && !isSelected && <span className="text-[8px] text-amber-600 font-bold bg-white/80 px-1 rounded">BN BẬN</span>}
                                             {isFull && !isSelected && <span className="text-[8px] text-rose-600 font-bold bg-white/80 px-1 rounded ml-1">ĐẦY</span>}
                                             {conflicts.length > 0 && !isSelected && <span className="text-[8px] text-amber-600 font-bold bg-white/80 px-1 rounded ml-1">LỖI NV</span>}
                                          </div>
                                        </button>
                                        
                                        {/* Hiển thị lỗi trùng hoặc vắng mặt */}
                                        {conflicts.length > 0 && (
                                          <div className="bg-amber-50 border border-amber-100 p-2 rounded-lg space-y-1">
                                            {conflicts.map((msg, i) => (
                                              <p key={i} className="text-[8px] font-bold text-amber-700 leading-tight flex items-start gap-1">
                                                <AlertTriangle size={8} className="shrink-0 mt-0.5" /> {msg}
                                              </p>
                                            ))}
                                          </div>
                                        )}

                                        <div className="absolute -top-2 -right-2 flex gap-1 opacity-0 group-hover/shift:opacity-100 transition-all z-10">
                                          <button
                                            type="button"
                                            onClick={(e) => { 
                                              e.stopPropagation(); 
                                              setEditingShiftId(shift.id);
                                              setIsCreatingShift(true);
                                              setNewShiftData({
                                                startTime: shift.startTime,
                                                endTime: shift.endTime,
                                                machineId: shift.machineId,
                                                staffId: shift.staffId,
                                                assistant1Id: shift.assistant1Id || '',
                                                assistant2Id: shift.assistant2Id || ''
                                              });
                                            }}
                                            className="w-7 h-7 bg-indigo-500 text-white rounded-full flex items-center justify-center transition-all shadow-lg hover:bg-indigo-600 hover:scale-110"
                                            title="Chỉnh sửa ca máy"
                                          >
                                            <Edit2 size={12} />
                                          </button>
                                          
                                          {isEmpty && !isSelected && (
                                            <button
                                              type="button"
                                              onClick={(e) => { 
                                                e.stopPropagation(); 
                                                if(confirm('Xác nhận xóa ca máy này? Hưỡng dẫn: Chỉ có thể xóa ca máy khi không có bệnh nhân thực hiện.')) {
                                                  onDeleteShift(shift.id); 
                                                }
                                              }}
                                              className="w-7 h-7 bg-rose-500 text-white rounded-full flex items-center justify-center transition-all shadow-lg hover:bg-rose-600 hover:scale-110"
                                              title="Xóa ca máy trống"
                                            >
                                              <Trash2 size={14} />
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                             </div>
                           ))}
                         </div>
                       ) : (
                         <div className="py-12 flex flex-col items-center justify-center bg-white border border-slate-200 border-dashed rounded-[2rem] text-slate-400">
                            <Monitor size={48} className="opacity-10 mb-4" />
                            <p className="text-xs font-bold italic">Chưa có ca máy nào được tạo cho ngày này.</p>
                            <p className="text-[10px] uppercase tracking-widest mt-1 opacity-60">Vui lòng sử dụng biểu mẫu phía trên để thêm mới.</p>
                         </div>
                       )}
                    </div>
                 </div>

                 <div className="p-5 border-t border-slate-100 bg-white flex justify-end shrink-0">
                    <button 
                      onClick={() => setIsShiftModalOpen(false)}
                      className="px-6 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-slate-200 transition-all"
                    >
                      Đóng cửa sổ
                    </button>
                 </div>
               </motion.div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
