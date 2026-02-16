'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Image from 'next/image';
import { uploadSlips } from '@/app/actions';

interface SelectedClass {
  classId: string;
  className: string;
  dateTime: string;
  sessionId: string; // ID ของ session ที่เลือก
}

interface StudentInfo {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  selectedClasses: SelectedClass[]; // รองรับหลายคลาส
  isConfirmed?: boolean; // สถานะว่ายืนยันแล้วหรือยัง
}

interface ClassInfo {
  id: string;
  class_name: string;
  price: number;
  discount: number;
  finalPrice: number;
  imageUrl?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
}

interface ClassGroup {
  key: string; // normalized key for grouping
  displayName: string; // what we show on card
  sessions: ClassInfo[]; // sessions that are from today onward (Asia/Bangkok)
  primary: ClassInfo; // representative session for card (earliest upcoming)
}

const normalizeClassNameKey = (name: string): string => {
  return (name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
};

// Normalize date string to YYYY-MM-DD (supports YYYY/MM/DD and YYYY-MM-DD)
const normalizeYMD = (dateString: string): string | null => {
  if (!dateString) return null;
  const parts = dateString.trim().split(/[\/\-]/);
  if (parts.length !== 3) return null;
  const [yRaw, mRaw, dRaw] = parts;
  const y = Number(yRaw);
  const m = Number(mRaw);
  const d = Number(dRaw);
  if (!y || !m || !d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

// Today in Asia/Bangkok as YYYY-MM-DD (so comparisons are consistent)
const todayBangkokYMD = (): string => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
};

// ฟังก์ชันแปลงวันที่เป็นรูปแบบไทย
const formatDateThai = (dateString: string): string => {
  if (!dateString) return '';
  
  try {
    // แปลงจาก "2025/12/13" หรือ "2025-12-13" เป็น Date
    const dateParts = dateString.split(/[\/\-]/);
    if (dateParts.length !== 3) return dateString;
    
    const year = parseInt(dateParts[0]);
    const month = parseInt(dateParts[1]);
    const day = parseInt(dateParts[2]);
    
    const date = new Date(year, month - 1, day);
    
    const thaiMonths = [
      'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
      'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
    ];
    
    const thaiDay = date.getDate();
    const thaiMonth = thaiMonths[date.getMonth()];
    const thaiYear = date.getFullYear() + 543; // แปลงเป็น พ.ศ.
    
    return `${thaiDay} ${thaiMonth} ${thaiYear}`;
  } catch (error) {
    return dateString; // ถ้าแปลงไม่ได้ ให้คืนค่าเดิม
  }
};

// ฟังก์ชันฟอร์แมตตัวเลขเงินให้มีคอมม่า (เช่น 50,000.00)
const formatMoney = (amount: number): string => {
  return (amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

export default function HomePage() {
  const [numberOfStudents, setNumberOfStudents] = useState<number>(1);
  const [students, setStudents] = useState<StudentInfo[]>([{ firstName: '', lastName: '', selectedClasses: [] }]);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [loadingClasses, setLoadingClasses] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [currentIndices, setCurrentIndices] = useState<{ [key: number]: number }>({});
  // Wizard UI (match mockup): show one student page at a time, then a summary page
  const [activeStudentIndex, setActiveStudentIndex] = useState<number>(0);
  const [wizardPage, setWizardPage] = useState<'student' | 'summary'>('student');
  const [showConfirmDialog, setShowConfirmDialog] = useState<boolean>(false);
  const [confirmDialogStep, setConfirmDialogStep] = useState<'summary' | 'payment'>('summary');
  const [emailErrors, setEmailErrors] = useState<{ [key: number]: string }>({});
  const [selectedSale, setSelectedSale] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [showApiErrorDialog, setShowApiErrorDialog] = useState<boolean>(false);
  const studentCardRefs = useRef<{ [key: number]: HTMLDivElement | null }>({});
  const [slipFiles, setSlipFiles] = useState<File[]>([]);
  const [slipPreviews, setSlipPreviews] = useState<string[]>([]);
  const [registrationUuid, setRegistrationUuid] = useState<string>('');
  const [isUploadingSlip, setIsUploadingSlip] = useState<boolean>(false);
  const [isRedirecting, setIsRedirecting] = useState<boolean>(false);
  const [discountCode, setDiscountCode] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [isCheckingDiscount, setIsCheckingDiscount] = useState<boolean>(false);
  const [discountError, setDiscountError] = useState<string>('');
  const [appliedDiscountCode, setAppliedDiscountCode] = useState<string>('');

  const closeConfirmDialog = () => {
    setShowConfirmDialog(false);
    setConfirmDialogStep('summary');
    setIsSubmitting(false);
  };

  const resetRegistrationForm = () => {
    closeConfirmDialog();
    setNumberOfStudents(1);
    setStudents([{ firstName: '', lastName: '', selectedClasses: [] }]);
    setCurrentIndices({});
    setActiveStudentIndex(0);
    setWizardPage('student');
    setEmailErrors({});
    setNameErrors({});
    setSelectedSale('');
    // เลื่อนกลับไปด้านบนเพื่อเริ่มใหม่
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Fetch classes from API
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        setLoadingClasses(true);
        setErrorMessage('');
        setShowApiErrorDialog(false);
        const response = await fetch('/api/classes');
        const data = await response.json();
        
        console.log('API Response:', data);
        
        if (response.ok && data.classes) {
          // Filter: เอาเฉพาะคลาสที่เป็น "วันนี้ขึ้นไป" (อิงเวลาไทย)
          const todayYMD = todayBangkokYMD();
          const upcomingSessions: ClassInfo[] = (data.classes as ClassInfo[])
            .map((c) => ({ ...c }))
            .filter((c) => {
              const ymd = normalizeYMD(c.date || '');
              if (!ymd) return true; // ถ้าไม่มี date ให้ยังแสดงไว้ (กันข้อมูลตกหล่น)
              return ymd >= todayYMD;
            });
          setClasses(upcomingSessions);
        } else {
          // Handle API error response
          const errorMsg = data.error || 'ไม่สามารถดึงข้อมูลได้';
          const details = data.details || '';
          setErrorMessage(`${errorMsg}${details ? ': ' + details : ''}`);
          setShowApiErrorDialog(true);
          console.error('API Error:', data);
        }
      } catch (error) {
        console.error('Error fetching classes:', error);
        setErrorMessage('เกิดข้อผิดพลาดในการเชื่อมต่อกับ API');
        setShowApiErrorDialog(true);
      } finally {
        setLoadingClasses(false);
      }
    };

    fetchClasses();
  }, []);

  // Group sessions by class_name => 1 card per class
  const classGroups: ClassGroup[] = useMemo(() => {
    const map = new Map<string, { displayName: string; sessions: ClassInfo[] }>();

    for (const session of classes) {
      const rawName = session.class_name || '';
      const key = normalizeClassNameKey(rawName);
      if (!key) continue;
      const displayName = rawName.trim().replace(/\s+/g, ' ');

      if (!map.has(key)) {
        map.set(key, { displayName, sessions: [] });
      }
      map.get(key)!.sessions.push(session);
    }

    const groups: ClassGroup[] = [];
    for (const [key, value] of map.entries()) {
      const sortedSessions = [...value.sessions].sort((a, b) => {
        const aYmd = normalizeYMD(a.date || '') || '9999-12-31';
        const bYmd = normalizeYMD(b.date || '') || '9999-12-31';
        if (aYmd !== bYmd) return aYmd.localeCompare(bYmd);
        const aStart = (a.startTime || '').replace(':', '') || '9999';
        const bStart = (b.startTime || '').replace(':', '') || '9999';
        return aStart.localeCompare(bStart);
      });
      const primary = sortedSessions[0] as ClassInfo;

      groups.push({
        key,
        displayName: value.displayName,
        sessions: sortedSessions,
        primary,
      });
    }

    // Sort cards by lowest final price first (tie-breaker by price)
    groups.sort((ga, gb) => {
      const aFinal = ga.primary.finalPrice || 0;
      const bFinal = gb.primary.finalPrice || 0;
      if (aFinal !== bFinal) return aFinal - bFinal;
      return (ga.primary.price || 0) - (gb.primary.price || 0);
    });

    return groups;
  }, [classes]);

  // ไม่ต้อง auto-select แล้ว เพราะผู้ใช้สามารถเลือกหลายคลาสได้

  // ตรวจสอบว่ากำลังโหลดข้อมูลหรือไม่
  const isInitialLoading = loadingClasses;

  // ฟังก์ชันตรวจสอบรูปแบบอีเมล
  const validateEmail = (email: string): boolean => {
    if (!email) return true; // ถ้าไม่มีอีเมล ให้ผ่าน (เป็น optional field)
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  // ฟังก์ชันตรวจสอบว่าเป็นภาษาอังกฤษเท่านั้น (อนุญาต a-z, A-Z, space, hyphen, apostrophe)
  const validateEnglishName = (name: string): boolean => {
    if (!name) return true; // ถ้าไม่มีค่า ให้ผ่าน
    const englishNameRegex = /^[a-zA-Z\s\-']+$/;
    return englishNameRegex.test(name);
  };

  const [nameErrors, setNameErrors] = useState<{ [key: string]: string }>({});

  const handleNumberOfStudentsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(e.target.value) || 0;
    setNumberOfStudents(value);
    
    // สร้าง array ของ students ตามจำนวนที่กรอก
    if (value > 0) {
      const currentLength = students.length;
      const newStudents: StudentInfo[] = [...students]; // คัดลอกข้อมูลเดิม
      
      if (value > currentLength) {
        // เพิ่มผู้เรียนใหม่
        for (let i = currentLength; i < value; i++) {
          newStudents.push({
            firstName: '',
            lastName: '',
            selectedClasses: [],
          });
        }
      } else if (value < currentLength) {
        // ลดจำนวนผู้เรียน (ตัดข้อมูลส่วนเกิน)
        newStudents.splice(value);
      }
      
      setStudents(newStudents);
    } else {
      setStudents([]);
    }
  };

  const handleStudentChange = (index: number, field: 'firstName' | 'lastName' | 'email' | 'phone', value: string) => {
    const newStudents = [...students];
    newStudents[index][field] = value;
    setStudents(newStudents);
    
    // Validate email เมื่อมีการเปลี่ยนแปลง
    if (field === 'email') {
      if (value && !validateEmail(value)) {
        setEmailErrors((prev) => ({
          ...prev,
          [index]: 'รูปแบบอีเมลไม่ถูกต้อง'
        }));
      } else {
        setEmailErrors((prev) => {
          const newErrors = { ...prev };
          delete newErrors[index];
          return newErrors;
        });
      }
    }

    // Validate ชื่อ/นามสกุล ต้องเป็นภาษาอังกฤษเท่านั้น
    if (field === 'firstName' || field === 'lastName') {
      const errorKey = `${index}-${field}`;
      if (value && !validateEnglishName(value)) {
        setNameErrors((prev) => ({
          ...prev,
          [errorKey]: 'กรุณากรอกเป็นภาษาอังกฤษเท่านั้น'
        }));
      } else {
        setNameErrors((prev) => {
          const newErrors = { ...prev };
          delete newErrors[errorKey];
          return newErrors;
        });
      }
    }
  };

  const handleRemoveStudent = (index: number) => {
    if (students.length > 1) {
      const newStudents = students.filter((_, i) => i !== index);
      setStudents(newStudents);
      setNumberOfStudents(newStudents.length);
      setWizardPage('student');
      setActiveStudentIndex((prev) => {
        // if removing a student before current, shift left
        if (prev > index) return prev - 1;
        // clamp to last index
        return Math.min(prev, Math.max(0, newStudents.length - 1));
      });
      
      // ลบ email error ของนักเรียนที่ถูกลบ และปรับ index ของ errors ที่เหลือ
      setEmailErrors((prev) => {
        const newErrors: { [key: number]: string } = {};
        Object.keys(prev).forEach((key) => {
          const errorIndex = parseInt(key);
          if (errorIndex < index) {
            newErrors[errorIndex] = prev[errorIndex];
          } else if (errorIndex > index) {
            newErrors[errorIndex - 1] = prev[errorIndex];
          }
          // ถ้า errorIndex === index ให้ข้าม (ลบออก)
        });
        return newErrors;
      });
    }
  };

  const handleAddStudent = () => {
    const newStudents = [...students, { firstName: '', lastName: '', selectedClasses: [] }];
    setStudents(newStudents);
    setNumberOfStudents(newStudents.length);
    setWizardPage('student');
    setActiveStudentIndex(newStudents.length - 1);
  };

  // Toggle เลือก/ยกเลิกคลาส
  const toggleClassSelection = (studentIndex: number, groupKey: string, sessionId: string) => {
    const group = classGroups.find(g => g.key === groupKey);
    const session = group?.sessions.find(s => s.id === sessionId) || group?.primary;
    if (!group || !session) return;

    const newStudents = [...students];
    const student = newStudents[studentIndex];
    const existingIndex = student.selectedClasses.findIndex(sc => sc.classId === groupKey);

    if (existingIndex !== -1) {
      // ถ้าเลือกอยู่แล้ว ให้ยกเลิก
      student.selectedClasses.splice(existingIndex, 1);
    } else {
      // ถ้ายังไม่เลือก ให้เพิ่ม
      student.selectedClasses.push({
        classId: groupKey,
        className: group.displayName,
        dateTime: `${session.date || ''} ${session.startTime || ''} - ${session.endTime || ''}`,
        sessionId: session.id,
      });
    }

    setStudents(newStudents);
  };

  // เปลี่ยน session ของคลาสที่เลือกไว้แล้ว
  const changeClassSession = (studentIndex: number, groupKey: string, newSessionId: string) => {
    const group = classGroups.find(g => g.key === groupKey);
    const session = group?.sessions.find(s => s.id === newSessionId);
    if (!group || !session) return;

    const newStudents = [...students];
    const student = newStudents[studentIndex];
    const classIndex = student.selectedClasses.findIndex(sc => sc.classId === groupKey);

    if (classIndex !== -1) {
      student.selectedClasses[classIndex].dateTime = `${session.date || ''} ${session.startTime || ''} - ${session.endTime || ''}`;
      student.selectedClasses[classIndex].sessionId = session.id;
      setStudents(newStudents);
    }
  };

  const handleConfirmClass = (studentIndex: number) => {
    const newStudents = [...students];
    newStudents[studentIndex].isConfirmed = true;
    setStudents(newStudents);
  };


  // ตรวจสอบว่ามีข้อมูลครบทุกคนหรือไม่
  const allStudentsComplete = students.every(student => 
    student.firstName && student.lastName && student.email && student.phone && validateEmail(student.email) && validateEnglishName(student.firstName) && validateEnglishName(student.lastName) && student.selectedClasses.length > 0
  );

  // คำนวณราคารวมของคลาสที่เลือก
  const calculateStudentTotal = (student: StudentInfo) => {
    return student.selectedClasses.reduce((sum, sc) => {
      const group = classGroups.find(g => g.key === sc.classId);
      const session = group?.sessions.find(s => s.id === sc.sessionId) || group?.primary;
      return sum + (session?.finalPrice || 0);
    }, 0);
  };

  // เตรียมข้อมูลสำหรับแสดงใน dialog
  const getSummaryData = () => {
    return students.map((student, index) => {
      const classesInfo = student.selectedClasses.map(sc => {
        const group = classGroups.find(g => g.key === sc.classId);
        const session = group?.sessions.find(s => s.id === sc.sessionId) || group?.primary;
        return {
          className: sc.className,
          dateTime: sc.dateTime,
          price: session?.price || 0,
          discount: session?.discount || 0,
          finalPrice: session?.finalPrice || 0,
        };
      });
      
      const totalPrice = classesInfo.reduce((sum, c) => sum + c.finalPrice, 0);
      
      return {
        index: index + 1,
        firstName: student.firstName,
        lastName: student.lastName,
        email: student.email || '',
        phone: student.phone || '',
        classes: classesInfo,
        totalPrice,
      };
    }).filter(data => data.firstName && data.lastName && data.classes.length > 0);
  };

  const summaryData = getSummaryData();
  const totalPriceBeforeDiscount = summaryData.reduce((sum, data) => sum + data.totalPrice, 0);
  const totalPrice = Math.max(0, totalPriceBeforeDiscount - discountAmount);

  // ฟังก์ชันสำหรับเช็ครหัสส่วนลด
  const handleCheckDiscount = async () => {
    if (!discountCode.trim()) {
      setDiscountError('กรุณากรอกรหัสส่วนลด');
      return;
    }

    setIsCheckingDiscount(true);
    setDiscountError('');

    try {
      const response = await fetch('/api/check-discount', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: discountCode.trim() }),
      });

      const result = await response.json();

      if (response.ok && result.valid) {
        setDiscountAmount(result.discount_amount || 0);
        setAppliedDiscountCode(discountCode.trim());
        setDiscountError('');
      } else {
        setDiscountAmount(0);
        setAppliedDiscountCode('');
        setDiscountError(result.error || 'รหัสส่วนลดไม่ถูกต้องหรือไม่สามารถใช้ได้');
      }
    } catch (error) {
      console.error('Error checking discount:', error);
      setDiscountAmount(0);
      setAppliedDiscountCode('');
      setDiscountError('เกิดข้อผิดพลาดในการเช็ครหัสส่วนลด');
    } finally {
      setIsCheckingDiscount(false);
    }
  };

  const handleConfirm = async () => {
    // หาการ์ดแรกที่ยังไม่กรอกข้อมูลครบ
    const incompleteIndex = students.findIndex((student, idx) => 
      !student.firstName || !student.lastName || !student.email || !student.phone || !validateEmail(student.email || '') || !validateEnglishName(student.firstName) || !validateEnglishName(student.lastName) || !!nameErrors[`${idx}-firstName`] || !!nameErrors[`${idx}-lastName`] || student.selectedClasses.length === 0
    );
    
    if (incompleteIndex !== -1) {
      // In wizard mode, jump back to the incomplete student page first
      setWizardPage('student');
      setActiveStudentIndex(incompleteIndex);

      // Then scroll/highlight (after UI switches)
      setTimeout(() => {
        const cardElement = studentCardRefs.current[incompleteIndex];
        if (cardElement) {
          cardElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          cardElement.classList.add('animate-pulse');
          setTimeout(() => {
            cardElement.classList.remove('animate-pulse');
          }, 2000);
        }
      }, 50);
    } else {
      // ถ้าข้อมูลครบทุกคน ให้บันทึกลง Airtable เลย
      setIsSubmitting(true);
      
      try {
        // ใช้ชื่อนักเรียนคนแรกเป็นผู้จ่ายเงิน
        const firstStudent = students[0];
        const payerName = `${firstStudent.firstName} ${firstStudent.lastName}`;
        
        // ใช้เบอร์โทรของคนแรกเป็น Phone_regis
        const firstStudentPhone = students[0]?.phone || '';
        
        // Flatten students with multiple classes into individual records
        const flattenedStudents: any[] = [];
        summaryData.forEach((data) => {
          data.classes.forEach((cls) => {
            flattenedStudents.push({
              firstName: data.firstName,
              lastName: data.lastName,
              email: data.email,
              phone: data.phone,
              selectedClassName: cls.className,
              selectedDateTime: cls.dateTime,
            });
          });
        });
        
        const registrationData = {
          students: flattenedStudents,
          selectedPayer: payerName,
          selectedPhone: firstStudentPhone,
          selectedSale: selectedSale || '',
          totalPrice: totalPrice,
          discountCode: appliedDiscountCode || '',
          discountAmount: discountAmount,
        };

        // Send to API
        const response = await fetch('/api/register', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(registrationData),
        });

        const result = await response.json();

        if (response.ok) {
          // เก็บ uuid สำหรับอัพโหลดสลิปทีหลัง
          if (result.uuid) {
            setRegistrationUuid(result.uuid);
          }
          // แสดงหน้าชำระเงิน
          setConfirmDialogStep('payment');
          setShowConfirmDialog(true);
        } else {
          alert(`เกิดข้อผิดพลาด: ${result.error || 'ไม่สามารถบันทึกข้อมูลได้'}`);
        }
      } catch (error) {
        console.error('Error submitting form:', error);
        alert('เกิดข้อผิดพลาดในการบันทึกข้อมูล');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-gray-50 to-slate-100">
      {/* Loading Dialog */}
      {isInitialLoading && (
        <div className="fixed inset-0 flex items-center justify-center z-50" style={{ backgroundColor: '#14213D' }}>
          <div className="flex flex-col items-center justify-center border-2 border-white rounded-2xl p-12 py-16 max-w-md w-full mx-4 min-h-[400px]">
            {/* Logo with pulse animation */}
            <div className="mb-6 animate-pulse">
              <Image
                src="/logo.png"
                alt="tless Club Logo"
                width={180}
                height={180}
                className="object-contain"
                priority
                unoptimized
              />
            </div>
            
            {/* Loading Text */}
            <h3 className="text-2xl font-bold text-white mb-2">
              ยินดีต้อนรับสู่โลก AI
            </h3>
            <p className="text-white/80 text-center text-sm">กรุณารอสักครู่...</p>
          </div>
        </div>
      )}

      {/* Loading Dialog สำหรับจองคลาส, อัพโหลดสลิป, และ Redirect */}
      {(isSubmitting || isUploadingSlip || isRedirecting) && (
        <div className="fixed inset-0 flex items-center justify-center z-[60] bg-black/50">
          <div className="bg-white rounded-xl shadow-2xl p-8 max-w-sm w-full mx-4">
            <div className="flex flex-col items-center justify-center">
              {/* Spinner */}
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mb-4"></div>
              {/* Loading Text */}
              <h3 className="text-xl font-bold text-slate-800 mb-2">
                {isSubmitting && 'กำลังบันทึกข้อมูล...'}
                {isUploadingSlip && 'กำลังอัพโหลดสลิป...'}
                {isRedirecting && 'กำลังเปลี่ยนหน้า...'}
              </h3>
              <p className="text-slate-600 text-center text-sm">
                กรุณารอสักครู่...
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Header Bar */}
      <div className="shadow-md border-b border-[#0f1728] sticky top-0 z-40" style={{ backgroundColor: '#14213D' }}>
        <div className="max-w-7xl mx-auto px-2 sm:px-4">
          <div className="flex items-center justify-center gap-2 py-2">
            {/* Logo */}
            <div className="flex-shrink-0">
              <Image
                src="/logo.png"
                alt="tless Club Logo"
                width={40}
                height={40}
                className="object-contain"
                priority
                unoptimized
              />
            </div>
            {/* Title */}
            <h1 className="text-base sm:text-lg md:text-xl font-bold text-white text-center">
              ยินดีต้อนรับสู่ระบบลงเทียบ Limitless Club
            </h1>
          </div>
        </div>
      </div>

      {/* Main Content - แสดงเมื่อโหลดเสร็จแล้ว */}
      {!isInitialLoading && (
      showApiErrorDialog ? (
      <div className="py-12 px-4 sm:py-16">
        <div className="max-w-xl mx-auto">
          <div className="bg-white border border-red-200 rounded-2xl shadow-xl p-8">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                <svg className="w-7 h-7 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
              </div>
              <div>
                <h2 className="text-2xl font-bold text-slate-800">เกิดข้อผิดพลาด</h2>
                <p className="mt-2 text-slate-700">
                  เกิดข้อผิดพลาด กรุณาติดต่อทีมงาน <span className="font-semibold">Limitless Club</span>
                </p>
                <p className="mt-2 text-sm text-slate-500">
                  (ระบบไม่สามารถดึงข้อมูลคลาสจาก Airtable ได้)
                </p>
              </div>
            </div>

            <div className="mt-6">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full px-6 py-3 bg-slate-700 text-white rounded-lg font-semibold hover:bg-slate-600 transition-colors"
              >
                ลองใหม่
              </button>
            </div>
          </div>
        </div>
      </div>
      ) : (
      <div className="py-2 px-2 sm:py-3 sm:px-3">
        {/* Mockup-style flow uses an inline Summary page with its own "จองคลาส" button */}

      {/* Dialog ชำระเงิน */}
      {showConfirmDialog && confirmDialogStep === 'payment' && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full">
            <div className="p-4 border-b border-slate-200">
              <h2 className="text-xl font-bold text-slate-800">ชำระเงิน</h2>
            </div>

            <div className="p-4">
              {/* ราคารวม */}
              <div className="bg-blue-100 border border-blue-300 rounded-lg px-4 py-2 mb-4">
                <div className="text-center">
                  {discountAmount > 0 ? (
                    <>
                      <div className="text-sm text-blue-700 mb-1">
                        <span className="line-through">{formatMoney(totalPriceBeforeDiscount)}</span>
                        {discountAmount > 0 && (
                          <span className="ml-2 text-red-600">-{formatMoney(discountAmount)}</span>
                        )}
                      </div>
                      <div>
                        <span className="text-blue-800 font-semibold">ยอดที่ต้องชำระ: </span>
                        <span className="text-xl font-bold text-blue-700">{formatMoney(totalPrice)}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-blue-800 font-semibold">ราคารวมทั้งหมด: </span>
                      <span className="text-xl font-bold text-blue-700">{formatMoney(totalPrice)}</span>
                    </>
                  )}
                </div>
              </div>

              {/* QR Code */}
              <div className="flex justify-center mb-4">
                <div className="w-48 h-48 bg-white border-2 border-slate-200 rounded-lg overflow-hidden">
                  <Image
                    src="/QR%20Payment.png"
                    alt="QR Code สำหรับชำระเงิน"
                    width={192}
                    height={192}
                    className="w-full h-full object-contain"
                    unoptimized
                  />
                </div>
              </div>

              {/* ปุ่มแนบสลิป */}
              <div className="mb-4">
                <label className="block w-full">
                  <div className={`w-full py-3 px-4 border-2 rounded-lg text-center cursor-pointer transition-colors ${
                    slipFiles.length > 0 
                      ? 'border-green-500 bg-green-50 text-green-700' 
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}>
                    {slipFiles.length > 0 ? `✓ เลือกแล้ว ${slipFiles.length} ไฟล์` : 'แนบสลิป (เลือกได้หลายรูป)'}
                  </div>
                  <input 
                    type="file" 
                    accept="image/*" 
                    multiple
                    className="hidden" 
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        setSlipFiles(prev => [...prev, ...files]);
                        files.forEach(file => {
                          const reader = new FileReader();
                          reader.onloadend = () => {
                            setSlipPreviews(prev => [...prev, reader.result as string]);
                          };
                          reader.readAsDataURL(file);
                        });
                      }
                    }}
                  />
                </label>
                {slipPreviews.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2 justify-center">
                    {slipPreviews.map((preview, idx) => (
                      <div key={idx} className="relative">
                        <div className="w-20 h-20 overflow-hidden rounded-lg border border-slate-200">
                          <Image 
                            src={preview} 
                            alt={`สลิป ${idx + 1}`} 
                            width={80}
                            height={80}
                            className="w-full h-full object-cover"
                            unoptimized
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSlipFiles(prev => prev.filter((_, i) => i !== idx));
                            setSlipPreviews(prev => prev.filter((_, i) => i !== idx));
                          }}
                          className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full text-xs flex items-center justify-center hover:bg-red-600"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ปุ่มยืนยันและย้อนกลับ */}
              <div className="space-y-2">
                <button
                  onClick={async () => {
                    if (slipFiles.length === 0) {
                      alert('กรุณาแนบสลิปก่อนยืนยันการชำระเงิน');
                      return;
                    }
                    
                    setIsUploadingSlip(true);
                    try {
                      // ใช้ Server Action แทน API
                      const formData = new FormData();
                      formData.append('uuid', registrationUuid);
                      slipFiles.forEach(file => {
                        formData.append('slips', file);
                      });
                      
                      const result = await uploadSlips(formData);
                      
                      if (result.success) {
                        // Redirect ไปที่ URL ที่ระบุ
                        if (registrationUuid) {
                          setIsUploadingSlip(false);
                          setIsRedirecting(true);
                          // หน่วงเวลาเล็กน้อยเพื่อให้เห็น loading
                          setTimeout(() => {
                            window.location.href = `https://limitless-app-s2.vercel.app/create/id?refid=${registrationUuid}`;
                          }, 500);
                        } else {
                          setIsUploadingSlip(false);
                          alert('ยืนยันการชำระเงินสำเร็จ');
                          resetRegistrationForm();
                        }
                      } else {
                        setIsUploadingSlip(false);
                        alert(`เกิดข้อผิดพลาด: ${result.message}`);
                      }
                    } catch (error) {
                      console.error('Error uploading slip:', error);
                      setIsUploadingSlip(false);
                      alert('เกิดข้อผิดพลาดในการอัพโหลดสลิป');
                    }
                  }}
                  disabled={isUploadingSlip || slipFiles.length === 0}
                  className={`w-full py-3 px-6 rounded-lg font-semibold transition-colors ${
                    isUploadingSlip || slipFiles.length === 0
                      ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  {isUploadingSlip ? 'กำลังอัพโหลด...' : 'ยืนยันการชำระเงิน'}
                </button>
                <button
                  onClick={() => {
                    setSlipFiles([]);
                    setSlipPreviews([]);
                    resetRegistrationForm();
                  }}
                  className="w-full py-3 px-6 rounded-lg font-semibold border-2 border-slate-300 text-slate-700 bg-white hover:bg-slate-50 transition-colors"
                >
                  ย้อนกลับ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-4xl mx-auto">
        <div className="bg-white rounded-lg shadow-lg border border-slate-200 p-3 sm:p-4">
          {/* กรอบข้อมูลชุดแรก - ชื่อ นามสกุล */}
          {students.length > 0 && (
<div className="mt-2 sm:mt-3">
                <div className="flex items-center justify-between mb-2 sm:mb-3">
                  <h2 className="text-sm sm:text-base font-semibold text-slate-800">
                  หน้าการเลือกคลาสเพื่อชำระเงิน
                </h2>
                <div className="text-sm font-semibold text-slate-600">
                  Page {wizardPage === 'summary' ? students.length + 1 : activeStudentIndex + 1} / {students.length + 1}
                </div>
              </div>

              {wizardPage === 'summary' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-slate-800">สรุปข้อมูลการสมัคร</h3>
                  </div>

                  {summaryData.map((data) => (
                    <div key={data.index} className="border border-slate-200 rounded-lg p-4 bg-white">
                      <div className="font-semibold text-slate-800 mb-2">ผู้สมัครคนที่ {data.index}</div>
                      <div className="text-sm text-slate-700 space-y-1">
                        <div>ชื่อ: {data.firstName} {data.lastName}</div>
                        <div>อีเมล: {data.email}</div>
                        <div>เบอร์โทร: {data.phone}</div>
                        
                        <div className="pt-2 mt-2 border-t border-slate-100">
                          <div className="font-semibold text-slate-800 mb-1">คลาสที่ลงทะเบียน ({data.classes.length} คลาส):</div>
                          {data.classes.map((cls, clsIdx) => (
                            <div key={clsIdx} className="ml-2 py-1 border-b border-slate-50 last:border-0">
                              <div className="font-medium text-slate-700">• {cls.className}</div>
                              <div className="text-xs text-slate-500 ml-2">{cls.dateTime}</div>
                              <div className="text-xs text-slate-600 ml-2">
                                {cls.discount > 0 ? (
                                  <span>
                                    <span className="line-through text-slate-400">{formatMoney(cls.price)}</span>
                                    {' → '}
                                    <span className="font-medium text-green-600">{formatMoney(cls.finalPrice)} บาท</span>
                                  </span>
                                ) : (
                                  <span className="font-medium">{formatMoney(cls.finalPrice)} บาท</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                        
                        <div className="pt-2 border-t border-slate-200 flex justify-between">
                          <span className="font-semibold">รวมต่อคน:</span>
                          <span className="font-bold text-green-700">{formatMoney(data.totalPrice)} บาท</span>
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* รหัสส่วนลด */}
                  <div className="border border-slate-200 rounded-lg p-4 bg-white">
                    <div className="font-semibold text-slate-800 mb-2">รหัสส่วนลด</div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={discountCode}
                        onChange={(e) => {
                          setDiscountCode(e.target.value);
                          setDiscountError('');
                        }}
                        placeholder="กรอกรหัสส่วนลด"
                        className="flex-1 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-800"
                        disabled={isCheckingDiscount || !!appliedDiscountCode}
                      />
                      {!appliedDiscountCode ? (
                        <button
                          type="button"
                          onClick={handleCheckDiscount}
                          disabled={isCheckingDiscount || !discountCode.trim()}
                          className="px-4 py-2 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {isCheckingDiscount ? 'กำลังเช็ค...' : 'ใช้ส่วนลด'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setDiscountCode('');
                            setDiscountAmount(0);
                            setAppliedDiscountCode('');
                            setDiscountError('');
                          }}
                          className="px-4 py-2 bg-red-600 text-white rounded-lg font-semibold hover:bg-red-700 transition-colors"
                        >
                          ยกเลิก
                        </button>
                      )}
                    </div>
                    {discountError && (
                      <div className="mt-2 text-sm text-red-600">{discountError}</div>
                    )}
                    {appliedDiscountCode && discountAmount > 0 && (
                      <div className="mt-2 text-sm text-green-600">
                        ✓ ใช้รหัสส่วนลด: {appliedDiscountCode} ลด {formatMoney(discountAmount)} บาท
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg bg-blue-100 border border-blue-300 px-5 py-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="font-semibold text-blue-800">ราคารวมทั้งหมด:</div>
                      <div className="text-xl sm:text-2xl font-bold text-blue-700">{formatMoney(totalPriceBeforeDiscount)} บาท</div>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex items-center justify-between text-sm">
                        <div className="text-blue-700">ส่วนลด:</div>
                        <div className="font-semibold text-red-600">-{formatMoney(discountAmount)} บาท</div>
                      </div>
                    )}
                    <div className="flex items-center justify-between mt-2 pt-2 border-t border-blue-300">
                      <div className="font-semibold text-blue-800">ยอดที่ต้องชำระ:</div>
                      <div className="text-xl sm:text-2xl font-bold text-blue-700">{formatMoney(totalPrice)} บาท</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setWizardPage('student')}
                      className="w-full py-3 px-6 rounded-lg font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    >
                      ย้อนกลับ
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirm}
                      disabled={isSubmitting}
                      className="w-full py-3 px-6 rounded-lg font-semibold bg-slate-800 text-amber-400 hover:bg-slate-900 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transition-all"
                    >
                      {isSubmitting ? 'กำลังบันทึก...' : 'จองคลาส'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 sm:space-y-6">
                  {students.map((student, index) => {
                    if (index !== activeStudentIndex) return null;

                    const currentIndex = currentIndices[index] || 0;
                  
                  // ตรวจสอบว่ากรอกข้อมูลครบหรือไม่
                  const isConfirmed = student.isConfirmed || false;
                  // ถ้ายืนยันแล้ว ให้ถือว่าครบแล้ว ไม่ต้องแสดงสีแดง
                  const hasNameError = !!nameErrors[`${index}-firstName`] || !!nameErrors[`${index}-lastName`];
                  const isIncomplete = isConfirmed ? false : (!student.firstName || !student.lastName || !student.email || !student.phone || !validateEmail(student.email || '') || !validateEnglishName(student.firstName) || !validateEnglishName(student.lastName) || student.selectedClasses.length === 0 || hasNameError);
                  
                  return (
                    <div
                      key={index}
                      ref={(el) => {
                        studentCardRefs.current[index] = el;
                      }}
                      className={`p-3 sm:p-4 rounded-lg border-2 transition-all relative ${
                        isIncomplete
                          ? 'bg-red-50 border-red-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      {/* ปุ่มลบ */}
                      {students.length > 1 && (
                        <button
                          onClick={() => handleRemoveStudent(index)}
                          className="absolute top-3 right-3 p-2 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors shadow-md hover:shadow-lg z-10"
                          aria-label="ลบผู้สมัคร"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                      
                      <div className="flex items-center justify-between mb-4 pr-10">
                        <h3 className={`text-base sm:text-lg font-semibold ${
                          isIncomplete ? 'text-red-700' : 'text-slate-700'
                        }`}>
                          ผู้สมัครคนที่ {index + 1}
                        </h3>
                        {isIncomplete && (
                          <div className="flex items-center gap-2 bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-semibold">
                            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                            </svg>
                            <span>กรุณากรอกข้อมูลให้ครบ</span>
                          </div>
                        )}
                      </div>
                      
                      {/* เลือกคลาสเรียน - สามารถเลือกได้หลายคลาส */}
                      <div className="mt-3">
                        <label className={`block text-xs font-semibold mb-2 ${
                          isIncomplete && student.selectedClasses.length === 0 ? 'text-red-700' : 'text-slate-700'
                        }`}>
                          เลือกคลาสเรียน (เลือกได้หลายคลาส) {isIncomplete && student.selectedClasses.length === 0 && <span className="text-red-500">*</span>}
                        </label>
                        
                        {loadingClasses ? (
                          <div className="text-center py-8">
                            <p className="text-slate-500">กำลังโหลดข้อมูลคลาส...</p>
                          </div>
                        ) : errorMessage ? (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                            <p className="text-red-700 text-sm">{errorMessage}</p>
                          </div>
                        ) : classGroups.length > 0 ? (
                          <div>
                            <div className="grid grid-cols-2 gap-2 sm:gap-3">
                              {classGroups.map((group) => {
                                const selectedClass = student.selectedClasses.find(sc => sc.classId === group.key);
                                const isSelected = !!selectedClass;
                                const selectedSessionId = selectedClass?.sessionId || group.primary?.id || '';

                                return (
                                  <div key={group.key} className="space-y-2">
                                    <button
                                      type="button"
                                      onClick={() => toggleClassSelection(index, group.key, group.primary?.id || '')}
                                      className={`w-full aspect-square rounded-lg border-2 overflow-hidden relative ${
                                        isSelected
                                          ? 'border-amber-500 ring-2 ring-amber-400 ring-offset-2'
                                          : 'border-slate-300 hover:border-slate-400'
                                      }`}
                                    >
                                      {group.primary?.imageUrl ? (
                                        <img
                                          src={group.primary.imageUrl}
                                          alt={group.displayName}
                                          className="w-full h-full object-cover"
                                          onError={(e) => {
                                            const target = e.target as HTMLImageElement;
                                            target.style.display = 'none';
                                            if (target.nextElementSibling) {
                                              (target.nextElementSibling as HTMLElement).style.display = 'flex';
                                            }
                                          }}
                                        />
                                      ) : null}
                                      <div
                                        className={`absolute inset-0 flex items-center justify-center bg-blue-600 text-white font-bold text-sm sm:text-base px-2 text-center ${
                                          group.primary?.imageUrl ? 'hidden' : ''
                                        }`}
                                      >
                                        {group.displayName}
                                      </div>
                                      {isSelected && (
                                        <div className="absolute top-1 right-1 bg-amber-500 text-slate-900 text-xs px-2 py-0.5 rounded-full font-bold">
                                          ✓
                                        </div>
                                      )}
                                    </button>

                                    <div className="text-xs text-slate-600 mt-2">วันที่และเวลา</div>
                                    <select
                                      value={selectedSessionId}
                                      onChange={(e) => changeClassSession(index, group.key, e.target.value)}
                                      disabled={!isSelected || group.sessions.length === 0}
                                      className={`w-full px-3 py-2 border rounded-lg text-sm ${
                                        isSelected
                                          ? 'bg-slate-800 border-amber-500 text-white'
                                          : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                      }`}
                                    >
                                      {group.sessions.length > 0 ? (
                                        group.sessions.map((s) => (
                                          <option key={s.id} value={s.id}>
                                            {formatDateThai(s.date || '')} / {s.startTime || ''} - {s.endTime || ''}
                                          </option>
                                        ))
                                      ) : (
                                        <option value={group.primary?.id || ''} disabled>
                                          ไม่มีรอบเรียนในอนาคต
                                        </option>
                                      )}
                                    </select>
                                  </div>
                                );
                              })}
                            </div>

                            {/* แสดงคลาสที่เลือกและราคารวม */}
                            {student.selectedClasses.length > 0 && (
                              <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                                <div className="text-xs font-semibold text-blue-800 mb-2">
                                  คลาสที่เลือก ({student.selectedClasses.length} คลาส):
                                </div>
                                <div className="space-y-1">
                                  {student.selectedClasses.map((sc, scIdx) => {
                                    const group = classGroups.find(g => g.key === sc.classId);
                                    const session = group?.sessions.find(s => s.id === sc.sessionId) || group?.primary;
                                    return (
                                      <div key={scIdx} className="text-xs text-slate-700 flex justify-between">
                                        <span>• {sc.className}</span>
                                        <span className="font-medium text-blue-700">{(session?.finalPrice || 0).toLocaleString('th-TH')} บาท</span>
                                      </div>
                                    );
                                  })}
                                </div>
                                <div className="mt-2 pt-2 border-t border-blue-200 flex justify-between items-center">
                                  <span className="text-sm font-bold text-blue-800">รวม:</span>
                                  <span className="text-lg font-bold text-blue-700">
                                    {calculateStudentTotal(student).toLocaleString('th-TH')} บาท
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-center py-8">
                            <p className="text-slate-500">ยังไม่มีคลาสเรียน</p>
                          </div>
                        )}

                      </div>

                      {/* ชื่อ นามสกุล - อยู่หลังเลือกคลาส */}
                      <div className="mt-3">
                        <h3 className="text-sm font-semibold text-slate-700 mb-2">
                          กรอกข้อมูลส่วนตัว
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor={`firstName-${index}`}
                              className={`block text-xs font-semibold mb-1 ${
                                (isIncomplete && !student.firstName) || nameErrors[`${index}-firstName`] ? 'text-red-700' : 'text-slate-700'
                              }`}
                            >
                              ชื่อ (EN) {isIncomplete && !student.firstName && <span className="text-red-500">*</span>}
                            </label>
                            <input
                              type="text"
                              id={`firstName-${index}`}
                              value={student.firstName}
                              onChange={(e) => handleStudentChange(index, 'firstName', e.target.value)}
                              className={`w-full px-2 py-1.5 sm:px-3 sm:py-2 bg-white rounded-lg focus:ring-2 focus:border text-slate-900 placeholder-slate-400 text-sm transition-colors ${
                                (isIncomplete && !student.firstName) || nameErrors[`${index}-firstName`]
                                  ? 'border-red-300 focus:ring-red-500 focus:border-red-500'
                                  : 'border-slate-300 focus:ring-slate-500 focus:border-slate-500'
                              }`}
                              placeholder="First Name"
                            />
                            {nameErrors[`${index}-firstName`] && (
                              <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                </svg>
                                {nameErrors[`${index}-firstName`]}
                              </p>
                            )}
                          </div>
                          <div>
                            <label
                              htmlFor={`lastName-${index}`}
                              className={`block text-xs font-semibold mb-1 ${
                                (isIncomplete && !student.lastName) || nameErrors[`${index}-lastName`] ? 'text-red-700' : 'text-slate-700'
                              }`}
                            >
                              นามสกุล (EN) {isIncomplete && !student.lastName && <span className="text-red-500">*</span>}
                            </label>
                            <input
                              type="text"
                              id={`lastName-${index}`}
                              value={student.lastName}
                              onChange={(e) => handleStudentChange(index, 'lastName', e.target.value)}
                              className={`w-full px-2 py-1.5 sm:px-3 sm:py-2 bg-white rounded-lg focus:ring-2 focus:border text-slate-900 placeholder-slate-400 text-sm transition-colors ${
                                (isIncomplete && !student.lastName) || nameErrors[`${index}-lastName`]
                                  ? 'border-red-300 focus:ring-red-500 focus:border-red-500'
                                  : 'border-slate-300 focus:ring-slate-500 focus:border-slate-500'
                              }`}
                              placeholder="Last Name"
                            />
                            {nameErrors[`${index}-lastName`] && (
                              <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                </svg>
                                {nameErrors[`${index}-lastName`]}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="mt-2">
                          <label
                            htmlFor={`email-${index}`}
                            className={`block text-xs font-semibold mb-1 ${
                              (isIncomplete && !student.email) || emailErrors[index] ? 'text-red-700' : 'text-slate-700'
                            }`}
                          >
                            อีเมล {(isIncomplete && !student.email) && <span className="text-red-500">*</span>}
                          </label>
                          <input
                            type="email"
                            id={`email-${index}`}
                            value={student.email || ''}
                            onChange={(e) => handleStudentChange(index, 'email', e.target.value)}
                            className={`w-full px-2 py-1.5 sm:px-3 sm:py-2 bg-white rounded-lg focus:ring-2 focus:border text-slate-900 placeholder-slate-400 text-sm transition-colors ${
                              (isIncomplete && !student.email) || emailErrors[index]
                                ? 'border-red-300 focus:ring-red-500 focus:border-red-500'
                                : 'border-slate-300 focus:ring-slate-500 focus:border-slate-500'
                            }`}
                            placeholder="กรอกอีเมล"
                          />
                          {emailErrors[index] && (
                            <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                              </svg>
                              {emailErrors[index]}
                            </p>
                          )}
                        </div>

                        {/* เบอร์โทร */}
                        <div className="mt-2 sm:col-span-2">
                          <label
                            htmlFor={`phone-${index}`}
                            className={`block text-xs font-semibold mb-1 ${
                              isIncomplete && !student.phone ? 'text-red-700' : 'text-slate-700'
                            }`}
                          >
                            เบอร์โทรศัพท์ {(isIncomplete && !student.phone) && <span className="text-red-500">*</span>}
                          </label>
                          <input
                            type="tel"
                            id={`phone-${index}`}
                            value={student.phone || ''}
                            onChange={(e) => handleStudentChange(index, 'phone', e.target.value)}
                            className={`w-full px-2 py-1.5 sm:px-3 sm:py-2 bg-white rounded-lg focus:ring-2 focus:border text-slate-900 placeholder-slate-400 text-sm transition-colors ${
                              isIncomplete && !student.phone
                                ? 'border-red-300 focus:ring-red-500 focus:border-red-500'
                                : 'border-slate-300 focus:ring-slate-500 focus:border-slate-500'
                            }`}
                            placeholder="กรอกเบอร์โทรศัพท์"
                          />
                        </div>
                      </div>

                      {/* ปุ่มยืนยันการเลือกคลาส - อยู่ล่างสุด */}
                      {classGroups.length > 0 && (
                        <div className="mt-3">
                          {(() => {
                            const hasSelectedClasses = student.selectedClasses.length > 0;
                            const hasValidEmail = student.email && validateEmail(student.email);
                            const hasValidNames = validateEnglishName(student.firstName) && validateEnglishName(student.lastName) && !nameErrors[`${index}-firstName`] && !nameErrors[`${index}-lastName`];
                            const canConfirm = student.firstName && student.lastName && student.phone && hasValidEmail && hasValidNames && hasSelectedClasses;
                            
                            return (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={handleAddStudent}
                                  className="w-full py-3 px-3 rounded-lg text-sm font-semibold border-2 border-slate-700 text-slate-700 bg-white hover:bg-slate-50 transition-colors"
                                >
                                  เพิ่มนักเรียน
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    // เช็คทุกการ์ดว่าข้อมูลครบหรือไม่
                                    const incompleteIdx = students.findIndex((s, idx) => {
                                      const hasNameErr = !!nameErrors[`${idx}-firstName`] || !!nameErrors[`${idx}-lastName`];
                                      return !s.firstName || !s.lastName || !s.email || !validateEmail(s.email || '') || !validateEnglishName(s.firstName) || !validateEnglishName(s.lastName) || hasNameErr || s.selectedClasses.length === 0;
                                    });
                                    
                                    if (incompleteIdx !== -1) {
                                      // พบการ์ดที่ไม่ครบ ให้ไปที่การ์ดนั้น
                                      setWizardPage('student');
                                      setActiveStudentIndex(incompleteIdx);
                                      return;
                                    }
                                    
                                    // ถ้าข้อมูลครบทุกคน
                                    handleConfirmClass(index);
                                    setWizardPage('summary');
                                  }}
                                  disabled={!canConfirm}
                                  className={`w-full py-3 px-3 rounded-lg text-sm font-semibold transition-all shadow-md ${
                                    !canConfirm
                                      ? 'bg-slate-200 text-slate-400 cursor-not-allowed border border-slate-300'
                                      : 'bg-slate-800 text-amber-400 hover:bg-slate-900 hover:shadow-lg'
                                  }`}
                                >
                                  ชำระเงิน
                                </button>
                              </div>
                            );
                          })()}
                          

                          {/* Navigation buttons between student pages */}
                          <div className="mt-2 flex gap-2">
                            {activeStudentIndex > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setWizardPage('student');
                                  setActiveStudentIndex((i) => Math.max(0, i - 1));
                                }}
                                className="flex-1 py-2 px-3 rounded-lg text-sm font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                ← ย้อนกลับ
                              </button>
                            )}
                            {activeStudentIndex < students.length - 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setWizardPage('student');
                                  setActiveStudentIndex((i) => Math.min(students.length - 1, i + 1));
                                }}
                                className="flex-1 py-2 px-3 rounded-lg text-sm font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                ถัดไป →
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                    </div>
                  );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
      )
      )}
    </div>
  );
}

