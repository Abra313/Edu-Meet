import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowLeft, ArrowRight, Bell, BookOpen, BriefcaseBusiness, CalendarDays, Check, ChevronDown, Download,
  CircleHelp, ClipboardCheck, Coins, CreditCard, GraduationCap, LayoutDashboard, LogOut, Menu, Plus,
  Eye, EyeOff, MessageCircle, Printer, School, Search, Send, Settings, Shield, Sparkles, Trash2, Users, X,
} from 'lucide-react';
import LandingPage from './LandingPage.jsx';
import { supabase, supabaseConfigured } from './lib/supabase.js';
import { loadAuthenticatedContext, normalizeWorkspace, saveSchoolWorkspace, updateSchoolProfile, provisionSchoolMember, updateSchoolMember, deleteSchoolMember, updateTeacherProfile, uploadTeacherProfilePhoto, uploadTeacherSignature, uploadSchoolAdminSignature, uploadEventFlyer, listSchoolNotifications, listParentPaymentReceipts, markSchoolNotificationRead, generateStudentLoginCredentials, startCbtAttempt, submitCbtAttempt, getMyCbtData, reviewCbtExam, listSchoolGalleryPhotos, uploadSchoolGalleryPhoto, deleteSchoolGalleryPhoto, listNotificationStates, updateNotificationState, listStudentResults, countPendingStudentResults, getStudentReportClassAverage, saveStudentResults, publishClassStudentResults, listMyPaidAccessGrants, listMyPublishedResultScopes, initializeStudentAccessPayment, verifyStudentAccessPayment, listSchoolFeeSchedules, createSchoolFeeSchedule, deleteSchoolFeeSchedule, generateSchoolFeeInvoice, listSchoolFeeInvoices, recordSchoolFeeInvoicePayment, initializeSchoolFeeInvoicePayment, verifySchoolFeeInvoicePayment, listSchoolPaystackBanks, verifySchoolPaystackBankAccount, createSchoolPaystackSubaccount, getSchoolPaystackAccount, subscribeToSchoolFinanceUpdates, subscribeToSchoolPaystackAccount, recordParentStudentIdCardView, getSchoolStudentIdCardViewStatus, getPlatformAdminDashboard, getPlatformSchoolDetails, deleteInactivePlatformSchool, setPlatformSchoolStatus, listPlatformUsers, setPlatformUserStatus, setPlatformAdmin, listPlatformAuditLogs, getPlatformSettings, updatePlatformSetting, listOpportunityHubItems, publishPlatformOpportunity, deletePlatformOpportunity, invokeAiCompanion, SCHOOL_GALLERY_CATEGORIES, isUuid } from './lib/schoolData.js';
import { clearPendingWorkspaceSync, deletePendingSyncOperation, getPendingSyncOperations, persistLocalWorkspace, queueSyncOperation, restoreLocalWorkspace } from './lib/offline.js';
import { getBrowserInstallPrompt } from './lib/pwa.js';
import { readFileAsDataUrl, removeSignatureBackground } from './lib/signatureImage.js';
import { validateCbtQuestions } from './lib/cbtQuestions.js';
import { createCbtAvailabilityEndAt, createCbtScheduledStartAt, getCbtExamAvailability, validateCbtExamDates, validateCbtExamDuration } from './lib/cbtAvailability.js';
import { getCbtActivityIds } from './lib/cbtActivity.js';

const KEYS = {
  session: '@edu-meet/session',
  studentSession: '@edu-meet/student-session',
  students: '@edu-meet/students',
  workspace: '@edu-meet/admin-workspace',
  passwords: '@edu-meet/web-passwords',
  opportunitySeen: '@edu-meet/opportunity-seen',
  cbtSeen: '@edu-meet/cbt-seen',
};
const CBT_CA_MAX_SCORE = 40;
const CBT_EXAM_MAX_SCORE = 60;
const CLASS_LEVELS = {
  Nursery: ['Nursery 1', 'Nursery 2', 'Nursery 3'],
  Primary: ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6'],
  'Junior Secondary': ['Junior Secondary 1', 'Junior Secondary 2', 'Junior Secondary 3'],
  'Senior Secondary': ['Senior Secondary 1', 'Senior Secondary 2', 'Senior Secondary 3'],
};
const COMMON_SUBJECTS = [
  'English Studies',
  'English Language',
  'Mathematics',
  'General Mathematics',
  'Nigerian Languages (Yoruba, Igbo, Hausa)',
  'Basic Science',
  'Basic Technology',
  'Basic Science and Technology',
  'Social Studies',
  'Civic Education',
  'Computer Studies / ICT',
  'Intermediate Science',
  'Physical and Health Education (PHE)',
  'Physical Education',
  'Health Education',
  'Security Education',
  'Christian Religious Studies (CRS)',
  'Islamic Studies',
  'Islamic Religious Studies (IRS)',
  'Nigerian History',
  'History',
  'Social and Citizenship Studies',
  'Citizenship and Heritage Studies',
  'Cultural and Creative Arts (CCA)',
  'Music',
  'French',
  'French Language',
  'Arabic Language',
  'Arabic',
  'Yoruba Language',
  'Igbo Language',
  'Hausa Language',
  'Basic Digital Literacy',
  'Digital Technologies',
  'Coding',
  'Business Studies',
  'Trade Subject / Vocational Studies',
  'Pre-vocational Studies',
  'Biology',
  'Chemistry',
  'Physics',
  'Agriculture',
  'Agricultural Science',
  'Computer Studies',
  'Further Mathematics',
  'Foods and Nutrition',
  'Geography',
  'Technical Drawing',
  'Government',
  'Visual Arts',
  'Literature in English',
  'Home Management',
  'Catering Craft',
  'Accounting',
  'Financial Accounting',
  'Commerce',
  'Marketing',
  'Economics',
  'Solar Photovoltaic Installation and Maintenance',
  'Fashion Design and Garment Making',
  'Livestock Farming',
  'Beauty and Cosmetology',
  'Computer Hardware and GSM Repairs',
  'Horticulture and Crop Production',
];
const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIMETABLE_PERIOD_TYPES = ['Lesson', 'Assembly', 'Break', 'Short break', 'Reading period', 'Closing time', 'Extra-curricular subject', 'School activity', 'Other'];
const ADMIN_SIGNATURE_SCHEMA_MESSAGE = 'Administrator signatures cannot be saved yet because the Supabase schools table is missing the admin_signature_url column. Apply 20261220140000_student_matric_and_id_signatures.sql in Supabase, then reload this page.';
const EMPTY_WORKSPACE = {
  profile: { schoolName: '', name: '', email: '', phone: '', address: '', session: '2026/2027', term: 'First term', currency: 'NGN' },
  students: [], staff: [], classes: [], attendance: [], classTimetable: [], scheduledAssessments: [], cbtExams: [], cbtAttempts: [],
  announcements: [], events: [], payments: [], feeCharges: [],
};
const NAVIGATION = [
  { id: 'home', label: 'Home', icon: LayoutDashboard },
  { id: 'opportunity-hub', label: 'Opportunity Hub', icon: BriefcaseBusiness },
  { id: 'ai-companion', label: 'My AI Companion', icon: Sparkles },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'people', label: 'People', icon: Users },
  { id: 'classes', label: 'Classes', icon: BookOpen },
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
  { id: 'schedule', label: 'Timetable', icon: CalendarDays },
  { id: 'scheme', label: 'Scheme of work', icon: BookOpen },
  { id: 'results', label: 'Results', icon: ClipboardCheck },
  { id: 'cbt', label: 'CBT exams', icon: ClipboardCheck },
  { id: 'updates', label: 'Notifications', icon: Bell },
  { id: 'finance', label: 'Finance', icon: Coins },
  { id: 'reports', label: 'Reports', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];
const todayKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const createId = () => `edu-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const readJson = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const bytesToHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, key, 256);
  return { salt: bytesToHex(salt), hash: bytesToHex(new Uint8Array(bits)) };
}
async function verifyPassword(password, saved) {
  if (!saved || typeof saved !== 'object' || !saved.salt || !saved.hash) return false;
  const salt = new Uint8Array(saved.salt.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
  const candidate = await hashPassword(password, salt);
  return candidate.hash === saved.hash;
}
const classLabel = (record) => [record.name, record.track, record.arm].filter(Boolean).join(' ');
const classImportKey = (value) => {
  const normalized = String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const juniorSecondary = normalized.match(/^(?:jss|js)([1-3])(.*)$/);
  if (juniorSecondary) return `juniorsecondary${juniorSecondary[1]}${juniorSecondary[2]}`;
  const seniorSecondary = normalized.match(/^(?:sss|ss)([1-3])(.*)$/);
  if (seniorSecondary) return `seniorsecondary${seniorSecondary[1]}${seniorSecondary[2]}`;
  return normalized;
};
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let insideQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (insideQuotes) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        insideQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"' && !field.trim()) {
      field = '';
      insideQuotes = true;
    } else if (character === '"') {
      throw new Error('The CSV contains an unexpected quote. Check that values containing commas are wrapped in quotes.');
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\r' || character === '\n') {
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      field = '';
      if (character === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }

  if (insideQuotes) throw new Error('The CSV ends inside a quoted value.');
  if (field || row.length) {
    row.push(field);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  return rows;
}
const schoolDisplayName = (workspace, user = null) => {
  const candidates = [
    workspace?.profile?.schoolName,
    user?.schoolName,
  ];
  const name = candidates.find((value) => String(value || '').trim()
    && !['Your school', 'School name', 'SCHOOL', 'School'].includes(String(value).trim()));
  return String(name || 'School').trim();
};
const money = (amount, currency = 'NGN') => {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(amount) || 0); }
  catch { return `${currency} ${(Number(amount) || 0).toLocaleString()}`; }
};
const formattedDate = (date) => date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date set';
const formattedTime = (timestamp) => timestamp ? new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '"';
const resultAccessScopeKey = (term, session) => `${session}:${term}`;
const gradeForPercentage = (percentage) => percentage >= 70 ? 'A' : percentage >= 60 ? 'B' : percentage >= 50 ? 'C' : percentage >= 45 ? 'D' : percentage >= 40 ? 'E' : 'F';
const gradeDescription = (percentage) => ({ A: 'Excellent', B: 'Very good', C: 'Good', D: 'Pass', E: 'Fair', F: 'Fail' })[gradeForPercentage(percentage)];
const ratingLabel = (rating) => ({ 1: 'Poor', 2: 'Fair', 3: 'Good', 4: 'Very good', 5: 'Excellent' })[Number(rating)] || '"';
const resultPercentage = (result) => (Number(result.ca_score) + Number(result.exam_score)) / (Number(result.ca_max) + Number(result.exam_max)) * 100;
const ordinal = (number) => {
  const suffix = number % 100 >= 11 && number % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[number % 10] || 'th';
  return `${number}${suffix}`;
};
function printPage(mode) {
  const cleanup = () => document.body.classList.remove(mode);
  document.body.classList.add(mode);
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
}
async function downloadAsJpeg(element, fileName) {
  if (!element) throw new Error('The result is not ready to export.');
  const { toJpeg } = await import('html-to-image');

  const isBroadsheet = element.classList.contains('class-results-broadsheet');
  const table = element.querySelector(isBroadsheet ? '.broadsheet-table' : '.report-card-table');
  const tableScroll = element.querySelector(isBroadsheet ? '.broadsheet-table-scroll' : '.table-scroll');
  const width = isBroadsheet
    ? Math.max(element.clientWidth, table?.scrollWidth || 0, 680)
    : Math.max(element.clientWidth, 900);
  const previousStyles = [element, tableScroll, table].filter(Boolean).map((node) => [node, node.getAttribute('style')]);

  try {
    element.classList.add('jpeg-exporting');
    element.style.width = `${width}px`;
    element.style.maxWidth = 'none';
    if (tableScroll) tableScroll.style.overflow = 'visible';
    if (table) {
      table.style.width = '100%';
      table.style.minWidth = '0';
      table.style.tableLayout = 'auto';
    }

    if (document.fonts?.ready) await document.fonts.ready;
    const height = element.scrollHeight;
    if (!height) throw new Error('The result has no visible content to export.');
    const pixelRatio = Math.min(2, 14000 / width, 14000 / height);
    const image = await toJpeg(element, {
      backgroundColor: '#ffffff',
      height,
      pixelRatio,
      quality: 0.95,
      width,
      style: { width: `${width}px`, maxWidth: 'none', overflow: 'visible' },
    });
    const link = document.createElement('a');
    link.download = fileName.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
    link.href = image;
    link.click();
  } finally {
    element.classList.remove('jpeg-exporting');
    previousStyles.forEach(([node, style]) => {
      if (style === null) node.removeAttribute('style');
      else node.setAttribute('style', style);
    });
  }
}
function visibleAnnouncementsForRole(announcements, role) {
  if (role === 'admin' || role === 'super-admin') return announcements;
  const audienceWord = { teacher: 'teacher', student: 'student', parent: 'parent' }[role];
  return announcements.filter((item) => {
    const audience = String(item.audience || 'Whole school').toLowerCase();
    return audience.includes('whole school') || audience.includes('all') || audience.includes(audienceWord || '');
  });
}
const AUDIENCE_ROLE_LABELS = { admin: 'Administrators', teacher: 'Teachers', student: 'Students', parent: 'Parents' };
function audienceDescription(item, workspace) {
  if (!Array.isArray(item.audienceRoles) && !Array.isArray(item.audienceClassIds)) {
    return item.audience || 'Whole school';
  }
  if (item.audienceRoles?.length === Object.keys(AUDIENCE_ROLE_LABELS).length) return 'Whole school';
  const roles = (item.audienceRoles || []).map((role) => AUDIENCE_ROLE_LABELS[role]).filter(Boolean);
  const classes = (item.audienceClassIds || [])
    .map((classId) => workspace.classes.find((schoolClass) => schoolClass.id === classId))
    .filter(Boolean)
    .map(classLabel);
  return [...roles, ...classes].join(', ') || 'No audience selected';
}
function visibleWorkspaceItemsForUser(items, user, workspace) {
  if (user.role === 'admin' || user.role === 'super-admin') return items;
  const profile = user.role === 'teacher'
    ? workspace.staff.find((member) => member.authUid === user.uid || member.email === user.email) || user.teacherProfile
    : null;
  const student = user.role === 'student'
    ? workspace.students.find((item) => item.authUid === user.uid || item.id === user.id || item.admissionNumber === user.admissionNumber)
    : null;
  const linkedAdmissions = user.role === 'parent'
    ? user.linkedStudentAdmissionNumbers || (user.linkedStudentAdmissionNumber ? [user.linkedStudentAdmissionNumber] : [])
    : [];
  const linkedStudents = workspace.students.filter((item) => linkedAdmissions.some((admission) =>
    String(item.admissionNumber || '').toUpperCase() === String(admission).toUpperCase()));
  const classNames = user.role === 'student'
    ? [student?.className || user.className]
    : user.role === 'parent' ? linkedStudents.map((item) => item.className) : [];
  const classIds = new Set([
    ...(profile?.classIds || []),
    ...workspace.classes
      .filter((schoolClass) => classNames.some((name) => classImportKey(name) === classImportKey(classLabel(schoolClass))))
      .map((schoolClass) => schoolClass.id),
  ]);

  return items.filter((item) => {
    if (!Array.isArray(item.audienceRoles) && !Array.isArray(item.audienceClassIds)) {
      return visibleAnnouncementsForRole([item], user.role).length > 0;
    }
    return (item.audienceRoles || []).includes(user.role)
      || (item.audienceClassIds || []).some((classId) => classIds.has(classId));
  });
}
const asEventNotification = (event) => ({
  ...event,
  id: `event:${event.id}`,
  message: event.type || 'School event',
  notificationKind: 'event',
});

function blankWorkspace(user) {
  return { ...EMPTY_WORKSPACE, profile: { ...EMPTY_WORKSPACE.profile, name: user.name || '', schoolName: user.schoolName || '', email: user.email || '' } };
}
function readWorkspace(user) {
  const saved = readJson(KEYS.workspace, null);
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return blankWorkspace(user);
  return Object.fromEntries(Object.entries(EMPTY_WORKSPACE).map(([key, fallback]) => [
    key,
    key === 'profile' ? { ...fallback, ...(saved.profile || {}) } : Array.isArray(saved[key]) ? saved[key] : [],
  ]));
}
function readableRole(role) { return role === 'super-admin' ? 'Super admin' : role[0].toUpperCase() + role.slice(1); }

function App() {
  const [user, setUser] = useState(null);
  const [workspace, setWorkspace] = useState(() => blankWorkspace({}));
  const [authLoading, setAuthLoading] = useState(true);
  const [activePage, setActivePage] = useState('home');
  const [authMode, setAuthMode] = useState('signIn');
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [loginType, setLoginType] = useState('staff');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState('');
  const [resendBusy, setResendBusy] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [modal, setModal] = useState('');
  const [editingCbtExam, setEditingCbtExam] = useState(null);
  const [timetableModalDay, setTimetableModalDay] = useState('Monday');
  const [generatedIdCard, setGeneratedIdCard] = useState(null);
  const [selectedPaymentReceipt, setSelectedPaymentReceipt] = useState(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [notificationStates, setNotificationStates] = useState({});
  const [notificationBusy, setNotificationBusy] = useState({});
  const [opportunities, setOpportunities] = useState([]);
  const [opportunitiesLoading, setOpportunitiesLoading] = useState(false);
  const [opportunitiesError, setOpportunitiesError] = useState('');
  const [opportunitySeenIds, setOpportunitySeenIds] = useState([]);
  const [opportunitySeenUid, setOpportunitySeenUid] = useState('');
  const [cbtSeenIds, setCbtSeenIds] = useState([]);
  const [cbtSeenUid, setCbtSeenUid] = useState('');
  const [pendingResultCount, setPendingResultCount] = useState(0);
  const [paidAccessGrants, setPaidAccessGrants] = useState([]);
  const [accessStatusLoading, setAccessStatusLoading] = useState(false);
  const [accessPaymentBusy, setAccessPaymentBusy] = useState('');
  const [onlineState, setOnlineState] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [publicSchool, setPublicSchool] = useState(null);
  const [publicSchoolError, setPublicSchoolError] = useState('');
  const [publicGalleryError, setPublicGalleryError] = useState('');
  const [publicSchoolLoading, setPublicSchoolLoading] = useState(false);
  const [publicSchoolReload, setPublicSchoolReload] = useState(0);

  useEffect(() => {
    const schoolCode = new URLSearchParams(window.location.search).get('school_code');
    if (!schoolCode) return undefined;
    if (!supabase) {
      setPublicSchoolError('This school page cannot load because the school directory is not configured.');
      return undefined;
    }

    let active = true;
    setPublicSchool(null);
    setPublicSchoolError('');
    setPublicGalleryError('');
    setPublicSchoolLoading(true);
    const loadPublicSchool = async () => {
      try {
        const { data: school, error } = await supabase.from('schools')
          .select('id, name, slug, school_code, phone, address, logo_url, website, motto')
          .eq('school_code', schoolCode.toUpperCase())
          .eq('status', 'active')
          .maybeSingle();
        if (error) throw error;
        if (!school) {
          setPublicSchoolError('We could not find a school page for that code.');
          return;
        }

        if (active) setPublicSchool({ ...school, gallery: [] });
        try {
          const { data: photos, error: galleryError } = await supabase.from('school_gallery')
            .select('id, storage_path, category, caption, created_at')
            .eq('school_id', school.id)
            .order('created_at', { ascending: false });
          if (galleryError) {
            if (galleryError.code === 'PGRST205' || galleryError.code === '42P01') {
              throw new Error('The school gallery database table is missing. Apply the pending gallery database migration, then reload this page.');
            }
            throw new Error(galleryError.message || 'The school gallery could not be loaded.');
          }
          const gallery = (photos || []).map((photo) => ({
            ...photo,
            publicUrl: supabase.storage.from('school-gallery').getPublicUrl(photo.storage_path).data.publicUrl,
          }));
          if (active) setPublicSchool((current) => current?.id === school.id ? { ...current, gallery } : current);
        } catch (error) {
          if (active) setPublicGalleryError(error instanceof Error ? error.message : error?.message || 'The school gallery could not be loaded.');
        }
      } catch (error) {
        if (active) setPublicSchoolError(error instanceof Error ? error.message : error?.message || 'The school page could not be loaded.');
      } finally {
        if (active) setPublicSchoolLoading(false);
      }
    };
    loadPublicSchool();
    return () => { active = false; };
  }, [publicSchoolReload]);

  useEffect(() => {
    if (!supabase) return undefined;
    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
        setAuthMode('resetPassword');
        setShowAuth(true);
        setAuthError('');
        setAuthNotice('Choose a new password for your account.');
      }
    });
    return () => subscription.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setNotificationStates({});
      return undefined;
    }
    let active = true;
    listNotificationStates(user)
      .then(({ states }) => {
        if (active) setNotificationStates(states);
      })
      .catch((error) => { if (active) setNotice(`Could not load notifications. ${error instanceof Error ? error.message : 'Please try again.'}`); });
    return () => { active = false; };
  }, [user?.uid, user?.schoolId]);

  useEffect(() => {
    if (!user) {
      setOpportunities([]);
      setOpportunitiesError('');
      setOpportunitiesLoading(false);
      return undefined;
    }
    if (!onlineState) {
      setOpportunitiesError('Connect to the internet to refresh Opportunity Hub.');
      setOpportunitiesLoading(false);
      return undefined;
    }
    if (!supabaseConfigured || !supabase) {
      setOpportunitiesError('Opportunity Hub requires secure account storage.');
      setOpportunitiesLoading(false);
      return undefined;
    }

    let active = true;
    let requestInFlight = false;
    const refreshOpportunities = () => {
      if (requestInFlight) return;
      requestInFlight = true;
      setOpportunitiesLoading(true);
      listOpportunityHubItems()
        .then((items) => {
          if (active) {
            setOpportunities(items);
            setOpportunitiesError('');
          }
        })
        .catch((error) => {
          if (active) setOpportunitiesError(error instanceof Error ? error.message : 'Could not load opportunities.');
        })
        .finally(() => {
          requestInFlight = false;
          if (active) setOpportunitiesLoading(false);
        });
    };
    refreshOpportunities();
    const interval = window.setInterval(refreshOpportunities, 300000);
    window.addEventListener('focus', refreshOpportunities);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshOpportunities);
    };
  }, [user?.uid, user?.role, onlineState]);

  useEffect(() => {
    if (!user?.uid) {
      setOpportunitySeenIds([]);
      setOpportunitySeenUid('');
      setCbtSeenIds([]);
      setCbtSeenUid('');
      return;
    }
    const opportunitySeen = readJson(`${KEYS.opportunitySeen}/${user.uid}`, []);
    const cbtSeen = readJson(`${KEYS.cbtSeen}/${user.uid}`, []);
    setOpportunitySeenIds(Array.isArray(opportunitySeen) ? opportunitySeen : []);
    setOpportunitySeenUid(user.uid);
    setCbtSeenIds(Array.isArray(cbtSeen) ? cbtSeen : []);
    setCbtSeenUid(user.uid);
  }, [user?.uid]);

  useEffect(() => {
    if (activePage !== 'opportunity-hub' || opportunitiesLoading || opportunitySeenUid !== user?.uid) return;
    if (!opportunities.some((item) => !opportunitySeenIds.includes(item.id))) return;
    const seen = [...new Set(opportunities.map((item) => item.id))];
    try {
      writeJson(`${KEYS.opportunitySeen}/${user.uid}`, seen);
      setOpportunitySeenIds(seen);
    } catch (error) {
      setNotice(`Could not save Opportunity Hub read status. ${error instanceof Error ? error.message : 'Local storage is unavailable.'}`);
    }
  }, [activePage, opportunities, opportunitiesLoading, opportunitySeenIds, opportunitySeenUid, user?.uid]);

  useEffect(() => {
    if (!user || user.role !== 'admin') {
      setPendingResultCount(0);
      return undefined;
    }
    if (!onlineState || !supabaseConfigured || !isUuid(user.schoolId)) return undefined;

    let active = true;
    let requestInFlight = false;
    const refreshPendingResults = () => {
      if (requestInFlight) return;
      requestInFlight = true;
      countPendingStudentResults(user.schoolId)
        .then((count) => { if (active) setPendingResultCount(count); })
        .catch((error) => {
          if (active) setNotice(`Could not load results awaiting approval. ${error instanceof Error ? error.message : 'Please try again.'}`);
        })
        .finally(() => { requestInFlight = false; });
    };
    refreshPendingResults();
    const interval = window.setInterval(refreshPendingResults, 30000);
    window.addEventListener('focus', refreshPendingResults);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshPendingResults);
    };
  }, [user?.uid, user?.role, user?.schoolId, onlineState]);

  useEffect(() => {
    if (!user || user.role !== 'parent' || !onlineState || !supabaseConfigured || !isUuid(user.schoolId)) return undefined;

    let active = true;
    let requestInFlight = false;
    let hasShownLoadError = false;
    const refreshParentReceipts = () => {
      if (requestInFlight) return;
      requestInFlight = true;
      listParentPaymentReceipts()
        .then((payments) => {
          if (active) {
            setWorkspace((current) => ({ ...current, payments }));
            hasShownLoadError = false;
          }
        })
        .catch((error) => {
          if (active && !hasShownLoadError) {
            setNotice(`Could not load payment receipts. ${error instanceof Error ? error.message : 'Please try again.'}`);
            hasShownLoadError = true;
          }
        })
        .finally(() => { requestInFlight = false; });
    };
    refreshParentReceipts();
    const interval = window.setInterval(refreshParentReceipts, 30000);
    window.addEventListener('focus', refreshParentReceipts);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshParentReceipts);
    };
  }, [user?.uid, user?.role, user?.schoolId, onlineState]);

  useEffect(() => {
    if (!user || !['student', 'parent'].includes(user.role)) {
      setPaidAccessGrants([]);
      setAccessStatusLoading(false);
      return undefined;
    }
    let active = true;
    setAccessStatusLoading(true);
    listMyPaidAccessGrants()
      .then((grants) => {
        if (active) setPaidAccessGrants(grants);
      })
      .catch((error) => {
        if (active) setNotice(`Could not load paid student access. ${error instanceof Error ? error.message : 'Please try again.'}`);
      })
      .finally(() => { if (active) setAccessStatusLoading(false); });
    return () => { active = false; };
  }, [user?.uid, user?.schoolId, user?.role]);

  useEffect(() => {
    if (!user || !['parent', 'student'].includes(user.role)) return undefined;
    const search = new URLSearchParams(window.location.search);
    const reference = search.get('reference') || search.get('trxref');
    if (!reference || search.get('access_payment') !== '1') return undefined;
    if (search.get('page') === 'results') setActivePage('results');
    search.delete('reference');
    search.delete('trxref');
    search.delete('access_payment');
    search.delete('page');
    const nextQuery = search.toString();
    window.history.replaceState({}, document.title, `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`);

    let active = true;
    verifyStudentAccessPayment(reference)
      .then(async (result) => {
        if (!active) return;
        if (!result.paid) {
          setNotice('Paystack has not confirmed the payment. No access was granted.');
          return;
        }
        setPaidAccessGrants(await listMyPaidAccessGrants());
        setNotice('Payment confirmed. Student access is now available.');
      })
      .catch((error) => {
        if (active) setNotice(`Could not verify the Paystack payment. ${error instanceof Error ? error.message : 'Please try again.'}`);
      });
    return () => { active = false; };
  }, [user?.uid, user?.role]);

  useEffect(() => {
    if (!user || user.role !== 'parent') return undefined;
    const search = new URLSearchParams(window.location.search);
    const reference = search.get('reference') || search.get('trxref');
    if (!reference || search.get('invoice_payment') !== '1') return undefined;
    setActivePage('home');
    search.delete('reference');
    search.delete('trxref');
    search.delete('invoice_payment');
    search.delete('page');
    const nextQuery = search.toString();
    window.history.replaceState({}, document.title, `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`);

    let active = true;
    verifySchoolFeeInvoicePayment(reference)
      .then((result) => {
        if (!active) return;
        if (result.paid) {
          setNotice(`Payment confirmed. Receipt ${result.receiptNumber || ''} is now available.`);
        } else if (result.overpaid) {
          setNotice('The payment succeeded, but the amount due changed while checkout was open. Contact the school administrator to resolve the extra payment.');
        } else {
          setNotice('Paystack has not confirmed the payment yet.');
        }
      })
      .catch((error) => {
        if (active) setNotice(`Could not verify the payment. ${error instanceof Error ? error.message : 'Please try again.'}`);
      });
    return () => { active = false; };
  }, [user?.uid, user?.role]);

  useEffect(() => {
    const updateConnection = () => setOnlineState(navigator.onLine);
    const handleOffline = () => { setOnlineState(false); setNotice('You are offline. Your recent changes are being stored locally.'); };
    const handleOnline = () => { setOnlineState(true); setNotice('Back online. Syncing your pending changes.'); };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', updateConnection);
    updateConnection();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', updateConnection);
    };
  }, []);

  useEffect(() => {
    const updatePrompt = () => setInstallPrompt(getBrowserInstallPrompt());
    window.addEventListener('pwa:needs-refresh', updatePrompt);
    updatePrompt();
    return () => window.removeEventListener('pwa:needs-refresh', updatePrompt);
  }, []);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        if (!supabaseConfigured || !supabase) {
          const local = readJson(KEYS.workspace, null);
          if (local && active) {
            setWorkspace(readWorkspace({}));
            setUser({ uid: 'local-demo', name: 'Offline user', email: 'offline@edu-meet.local', schoolId: 'local', schoolName: 'Your school', role: 'admin' });
          }
          return;
        }
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session) {
          const local = readJson(KEYS.workspace, null);
          if (local && active) {
            setWorkspace(readWorkspace({}));
            setUser({ uid: 'local-demo', name: 'Offline user', email: 'offline@edu-meet.local', schoolId: 'local', schoolName: 'Your school', role: 'admin' });
          }
          return;
        }
        let context;
        try {
          context = await loadAuthenticatedContext(data.session.user);
        } catch (error) {
          const cached = !navigator.onLine ? await restoreLocalWorkspace({ uid: data.session.user.id }) : null;
          if (!cached) throw error;

          const cachedWorkspace = normalizeWorkspace(cached);
          const cachedUser = cached._offlineUser || {};
          const authUser = data.session.user;
          const user = {
            uid: authUser.id,
            id: cachedUser.id || authUser.id,
            name: cachedUser.name || cachedWorkspace.profile.name || authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'School user',
            email: cachedUser.email || authUser.email || '',
            schoolId: [cachedUser.schoolId, authUser.user_metadata?.school_id].find(isUuid) || '',
            schoolName: cachedUser.schoolName || cachedWorkspace.profile.schoolName || authUser.user_metadata?.school_name || 'Your school',
            role: cachedUser.role || authUser.user_metadata?.role || 'admin',
            status: cachedUser.status || 'Active',
            phone: cachedUser.phone || '',
            admissionNumber: cachedUser.admissionNumber || '',
            className: cachedUser.className || '',
          };
          if (active) {
            setWorkspace(cachedWorkspace);
            setUser(user);
          }
          return;
        }
        if (active) {
          setWorkspace(context.workspace);
          setUser(context.user);
          await persistLocalWorkspace(context.user, context.workspace);
        }
      } catch (error) {
        if (active) {
          const fallback = readJson(KEYS.workspace, null);
          if (fallback) {
            setWorkspace(readWorkspace({}));
            setUser({ uid: 'local-demo', name: 'Offline user', email: 'offline@edu-meet.local', schoolId: 'local', schoolName: 'Your school', role: 'admin' });
          } else {
            setAuthMode('signIn');
            setLoginType('staff');
            setShowAuth(true);
          }
          setAuthError(`Could not restore your saved session. ${error instanceof Error ? error.message : 'Please sign in again.'}`);
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };
    restoreSession();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!['admin', 'teacher', 'student', 'parent'].includes(user?.role)
      || !supabase || !isUuid(user?.schoolId)) return undefined;
    let active = true;
    let refreshing = false;
    const refreshCbtData = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const cbtData = await getMyCbtData();
        if (active) {
          setWorkspace((current) => ({
            ...current,
            cbtExams: cbtData.exams,
            cbtAttempts: cbtData.attempts,
          }));
        }
      } catch (error) {
        if (active) setNotice(`Could not refresh CBT approval requests. ${error instanceof Error ? error.message : 'Please try again.'}`);
      } finally {
        refreshing = false;
      }
    };
    refreshCbtData();
    const pollingId = window.setInterval(refreshCbtData, 20000);
    return () => {
      active = false;
      window.clearInterval(pollingId);
    };
  }, [user?.role, user?.uid]);

  useEffect(() => {
    if (!isUuid(user?.schoolId) || !supabase) return undefined;
    const schoolId = user.schoolId;
    const refreshSchoolProfile = async () => {
      // Re-read the authoritative school row on every startup and school update.
      // A stale workspace or user metadata must never override this value.
      const { data: school, error } = await supabase
        .from('schools')
        .select('name, school_code, phone, address, logo_url, motto')
        .eq('id', schoolId)
        .maybeSingle();
      if (error || !school) return;
      setWorkspace((current) => ({
        ...current,
        profile: {
          ...current.profile,
          schoolName: school.name || current.profile.schoolName,
          schoolCode: school.school_code || current.profile.schoolCode,
          phone: school.phone || current.profile.phone,
          address: school.address || current.profile.address,
          logoDataUri: school.logo_url || current.profile.logoDataUri,
          reportCardMotto: school.motto || current.profile.reportCardMotto,
        },
      }));
      setUser((current) => current ? { ...current, schoolName: school.name || current.schoolName } : current);
    };
    refreshSchoolProfile();
    const channel = supabase
      .channel(`school-profile-${schoolId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'schools', filter: `id=eq.${schoolId}` }, refreshSchoolProfile)
      .subscribe();
    const pollingId = window.setInterval(refreshSchoolProfile, 30000);
    return () => {
      window.clearInterval(pollingId);
      supabase.removeChannel(channel);
    };
  }, [user?.schoolId]);

  const persistWorkspace = async (updated) => {
    let localPersistenceError = null;
    if (user) {
      const localRecord = await persistLocalWorkspace(user, updated);
      const syncOperation = await queueSyncOperation({ userId: user.uid, entity: 'workspace', payload: updated });
      if (!localRecord || !syncOperation) {
        localPersistenceError = new Error('Could not save your workspace locally for offline sync.');
      }
    }
    try {
      await saveSchoolWorkspace(updated);
      if (user) await clearPendingWorkspaceSync(user.uid);
    } catch (error) {
      if (navigator.onLine) {
        throw error;
      }
      if (localPersistenceError) throw localPersistenceError;
      setNotice('You are offline. The workspace was saved in your browser and will sync when the connection returns.');
    }
    setWorkspace(updated);
  };

  useEffect(() => {
    if (!user || !supabaseConfigured || !supabase || !onlineState) return undefined;

    let active = true;
    const syncPendingWorkspace = async () => {
      const pending = await getPendingSyncOperations(user.uid);
      const latestWorkspace = pending.filter((operation) => operation.entity === 'workspace').at(-1);
      if (latestWorkspace) {
        try {
          await saveSchoolWorkspace(latestWorkspace.payload);
          await clearPendingWorkspaceSync(user.uid);
        } catch (error) {
          if (!active) return;
          const message = error instanceof Error ? error.message : 'Please try again when you are online.';
          setNotice(`Could not sync your saved changes. ${message}`);
          return;
        }
      }

      const resultOperations = pending.filter((operation) => operation.entity === 'student-results');
      for (const operation of resultOperations) {
        try {
          await saveStudentResults(operation.payload);
          await deletePendingSyncOperation(operation.id);
        } catch (error) {
          if (active) setNotice(`Could not sync offline student results. ${error instanceof Error ? error.message : 'Please try again.'}`);
          return;
        }
      }
      const profileOperations = pending.filter((operation) => operation.entity === 'profile');
      for (const operation of profileOperations) {
        try {
          await updateSchoolMember(operation.payload);
          await deletePendingSyncOperation(operation.id);
        } catch (error) {
          if (active) setNotice(`Could not sync offline profile changes. ${error instanceof Error ? error.message : 'Please try again.'}`);
          return;
        }
      }
      if (active && (latestWorkspace || resultOperations.length || profileOperations.length)) setNotice('Your offline changes have synced to the database.');
    };

    syncPendingWorkspace();
    return () => { active = false; };
  }, [user, onlineState]);

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setUser(null);
    setWorkspace(blankWorkspace({}));
    setActivePage('home');
    setAuthMode('signIn');
    setShowAuth(false);
    setAuthError('');
    setPasswordRecovery(false);
  };

  const handlePublishOpportunity = async (opportunity) => {
    if (user?.role !== 'super-admin') throw new Error('Only platform administrators can publish opportunities.');
    const published = await publishPlatformOpportunity(opportunity);
    setOpportunities((current) => [published, ...current.filter((item) => item.id !== published.id)]);
    setOpportunitiesError('');
    return published;
  };
  const handleDeleteOpportunity = async (opportunityId) => {
    if (user?.role !== 'super-admin') throw new Error('Only platform administrators can delete opportunities.');
    const result = await deletePlatformOpportunity(opportunityId);
    setOpportunities((current) => current.filter((item) => item.id !== result.id));
    return result;
  };

  const handleAuth = async (event) => {
    event.preventDefault();
    setAuthError('');
    setAuthNotice('');
    if (!supabase || !supabaseConfigured) {
      setAuthError('Secure account storage is not configured. Check the environment settings and restart the app.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') || '');
    if (authMode === 'forgotPassword') {
      const email = String(form.get('email') || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setAuthError('Enter a valid email address.'); return; }
      setAuthBusy(true);
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/` });
        if (error) throw error;
        setAuthNotice('If an account exists for that email, a password reset link has been sent.');
      } catch (error) {
        setAuthError(error instanceof Error ? error.message : 'Could not request a password reset.');
      } finally { setAuthBusy(false); }
      return;
    }
    if (password.length < 8) { setAuthError('Your password must be at least 8 characters.'); return; }
    if (authMode === 'resetPassword') {
      const confirmPassword = String(form.get('confirmPassword') || '');
      if (password !== confirmPassword) { setAuthError('The passwords do not match.'); return; }
      setAuthBusy(true);
      try {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        setUser(null);
        setPasswordRecovery(false);
        setAuthMode('signIn');
        setAuthNotice('Your password has been updated. Sign in with your new password.');
      } catch (error) {
        setAuthError(error instanceof Error ? error.message : 'Could not update your password.');
      } finally { setAuthBusy(false); }
      return;
    }
    setAuthBusy(true);
    try {
      if (authMode === 'signUp') {
        const name = String(form.get('name') || '').trim();
        const email = String(form.get('email') || '').trim().toLowerCase();
        const schoolName = String(form.get('schoolName') || '').trim();
        const schoolCode = String(form.get('schoolCode') || '').trim().toUpperCase();
        const confirmPassword = String(form.get('confirmPassword') || '');
        if (!name) throw new Error('Enter your full name.');
        if (!schoolName) throw new Error('Enter your school name.');
        if (!/^[A-Z0-9]{2,8}\/\d{4}\/\d{4}$/.test(schoolCode)) throw new Error('School code must use the format EJS/2000/0001.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
        if (password !== confirmPassword) throw new Error('The passwords do not match.');
        setPendingConfirmationEmail('');
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: { signup_type: 'school_owner', full_name: name, school_name: schoolName, school_code: schoolCode },
          },
        });
        if (error) throw error;
        if (!data.user) throw new Error('The new account was not created. Please try again.');
        if (!data.session) {
          setPendingConfirmationEmail(email);
          setAuthNotice('Your account was created. A confirmation email was requested. Check your inbox and spam folder; if it does not arrive, use the resend option below.');
          return;
        }
        const context = await loadAuthenticatedContext(data.user);
        setWorkspace(context.workspace);
        setUser(context.user);
        await persistLocalWorkspace(context.user, context.workspace);
        return;
      }
      if (loginType === 'student') {
        const admissionNumber = String(form.get('admissionNumber') || '').trim().toUpperCase();
        if (!admissionNumber) throw new Error('Enter your matric number.');
        const { data, error } = await supabase.functions.invoke('student-sign-in', { body: { admissionNumber, password } });
        if (error) {
          if (/failed to send a request to the edge function|failed to fetch/i.test(error.message || '')
            && !(error.context instanceof Response)) {
            const functionUrl = `${supabase.supabaseUrl.replace(/\/$/, '')}/functions/v1/student-sign-in`;
            const detail = error.context instanceof Error ? ` Browser detail: ${error.context.message}` : '';
            throw new Error(`The browser could not reach ${functionUrl}. Confirm the published app uses the Supabase project where student-sign-in is deployed, and check browser network/CORS access.${detail}`);
          }
          let message = error.message || 'Student sign-in failed. Please try again.';
          if (error.context instanceof Response) {
            const responseBody = await error.context.clone().json().catch(() => null);
            message = responseBody?.error || responseBody?.message || `Student sign-in failed (HTTP ${error.context.status}).`;
          }
          throw new Error(message);
        }
        if (data?.error) throw new Error(data.error);
        if (!data?.access_token || !data?.refresh_token) throw new Error('Student sign-in did not return a valid session. Please try again.');
        const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
        if (sessionError) throw sessionError;
        const context = await loadAuthenticatedContext(sessionData.user);
        setWorkspace(context.workspace);
        setUser(context.user);
        await persistLocalWorkspace(context.user, context.workspace);
        return;
      }
      const email = String(form.get('email') || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const context = await loadAuthenticatedContext(data.user);
      setWorkspace(context.workspace);
      setUser(context.user);
      await persistLocalWorkspace(context.user, context.workspace);
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : error instanceof Error ? error.message : 'We could not sign in. Please try again.';
      setAuthError(message);
    } finally { setAuthBusy(false); }
  };

  const resendConfirmation = async () => {
    if (!supabase || !pendingConfirmationEmail) return;
    setAuthError('');
    setAuthNotice('');
    setResendBusy(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: pendingConfirmationEmail,
        options: { emailRedirectTo: `${window.location.origin}/` },
      });
      if (error) throw error;
      setAuthNotice('A new confirmation email was requested. Check your inbox and spam folder.');
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Could not resend the confirmation email. Please try again.');
    } finally {
      setResendBusy(false);
    }
  };

  const visibleNav = useMemo(() => {
    if (!user) return NAVIGATION;
    if (user.role === 'admin') return NAVIGATION.filter((item) => item.id !== 'ai-companion');
    if (user.role === 'super-admin') return [
      NAVIGATION[0],
      NAVIGATION[1],
      { id: 'access', label: 'Schools', icon: School },
      { id: 'platform-users', label: 'Users', icon: Users },
      { id: 'platform-audit', label: 'Audit logs', icon: Activity },
      { id: 'platform-settings', label: 'Platform settings', icon: Settings },
    ];
    if (user.role === 'teacher') {
      const teacherType = user.teacherProfile?.teacherType;
      return NAVIGATION.filter((item) => ['home', 'opportunity-hub', 'calendar', 'people', 'attendance', 'schedule', 'scheme', 'results', 'cbt', 'updates', 'settings'].includes(item.id)
        && (item.id !== 'results' || teacherType === 'class'));
    }
    if (user.role === 'student') return NAVIGATION.filter((item) => ['home', 'opportunity-hub', 'calendar', 'schedule', 'scheme', 'results', 'attendance', 'cbt', 'updates', 'settings'].includes(item.id));
    return NAVIGATION.filter((item) => ['home', 'opportunity-hub', 'calendar', 'results', 'updates', 'attendance', 'settings'].includes(item.id));
  }, [user]);

  const navigate = (page) => {
    if (page === 'scheme' && user?.role === 'parent') page = 'home';
    if (page === 'cbt' && user?.uid && cbtSeenUid === user.uid) {
      const seen = getCbtActivityIds(user, workspace);
      try {
        writeJson(`${KEYS.cbtSeen}/${user.uid}`, seen);
        setCbtSeenIds(seen);
      } catch (error) {
        setNotice(`Could not save CBT read status. ${error instanceof Error ? error.message : 'Local storage is unavailable.'}`);
      }
    }
    setActivePage(page);
    setMobileNavOpen(false);
    setQuery('');
  };

  const requestAccessPayment = async (feature, targetTerm, targetSession, targetStudentAdmission) => {
    if (accessPaymentBusy) return false;
    if (user.role !== 'parent') {
      setNotice('Ask your parent or guardian to pay for access to this student feature.');
      return false;
    }
    if (!targetStudentAdmission) {
      setNotice('Choose a linked student before starting the payment.');
      return false;
    }
    setAccessPaymentBusy(feature);
    try {
      const result = await initializeStudentAccessPayment(feature, targetStudentAdmission, targetTerm, targetSession);
      if (result.alreadyPaid) {
        setPaidAccessGrants(await listMyPaidAccessGrants());
        setNotice('This access has already been paid for.');
        return true;
      }
      if (!result.authorizationUrl) throw new Error('Paystack did not return a checkout link.');
      window.location.assign(result.authorizationUrl);
      return true;
    } catch (error) {
      setNotice(`Could not start the Paystack payment. ${error instanceof Error ? error.message : 'Please try again.'}`);
      return false;
    } finally {
      setAccessPaymentBusy('');
    }
  };

  const changeNotificationState = async (announcementId, action) => {
    if (notificationBusy[announcementId]) return;
    const previousState = notificationStates[announcementId];
    const field = action === 'read' ? 'readAt' : 'deletedAt';
    setNotificationStates((current) => ({
      ...current,
      [announcementId]: { ...(current[announcementId] || {}), [field]: new Date().toISOString() },
    }));
    setNotificationBusy((current) => ({ ...current, [announcementId]: true }));
    try {
      await updateNotificationState(user, announcementId, action);
    } catch (error) {
      setNotificationStates((current) => {
        const updated = { ...current };
        if (previousState) updated[announcementId] = previousState;
        else delete updated[announcementId];
        return updated;
      });
      setNotice(`Could not ${action === 'read' ? 'mark this notification as read' : 'delete this notification'}. ${error instanceof Error ? error.message : 'Please try again.'}`);
    } finally {
      setNotificationBusy((current) => ({ ...current, [announcementId]: false }));
    }
  };

  const addRecord = async (kind, values) => {
    if (kind === 'period') {
      if (user.role === 'admin') {
        // Administrators may manage the whole timetable.
      } else if (user.role === 'teacher') {
        const teacherProfile = workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
        if (teacherProfile?.teacherType !== 'class') throw new Error('Only class teachers can add or update timetable activities.');
      } else {
        throw new Error('Only school administrators and class teachers can create timetable periods.');
      }
    }
    if (['assessment', 'cbtExam'].includes(kind) && user.role !== 'teacher') throw new Error('Only teachers can create tests and CBT exams.');
    if (kind === 'student' && user.role === 'teacher') {
      const teacherProfile = workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
      if (teacherProfile?.teacherType !== 'class') throw new Error('Only class teachers can add students.');
      const assignedClass = workspace.classes.find((item) => (teacherProfile.classIds || []).includes(item.id));
      const studentClass = workspace.classes.find((item) => classLabel(item).trim().toLowerCase() === String(values.className || '').trim().toLowerCase());
      if (!assignedClass || !studentClass || !(teacherProfile.classIds || []).includes(studentClass.id)) {
        throw new Error('A class teacher can only add students to an assigned class.');
      }
    }
    if (['teacher', 'parent', 'class', 'payment'].includes(kind) && user.role !== 'admin') {
      throw new Error('Only a school administrator can manage this record.');
    }
    if (kind === 'student' && !['admin', 'super-admin', 'teacher'].includes(user.role)) {
      throw new Error('Only administrators and class teachers can add students.');
    }

    const id = createId();
    const updated = { ...workspace };
    const now = todayKey();
    let idCard = null;
    let paymentReceipt = null;
    if (kind === 'student') {
      if (!values.name.trim()) throw new Error('Student full name is required.');
      if (!values.className) throw new Error('Assign the student to a class and arm.');
      if (!values.gender) throw new Error('Select the student gender.');
      if (!values.dateOfBirth) throw new Error('Enter the student date of birth.');
      if (!values.stateOfOrigin?.trim()) throw new Error('Enter the student state of origin.');
      if (!values.parentName?.trim()) throw new Error('Enter the parent or guardian name.');
      if (!values.parentPhone?.trim()) throw new Error('Enter the parent or guardian phone number.');
      const studentSubjects = Array.isArray(values.subjects) ? [...new Set(values.subjects.map((subject) => String(subject).trim()).filter(Boolean))] : [];
      if (!studentSubjects.length) throw new Error('Assign at least one subject to the student.');
      if (values.password.length < 8) throw new Error('Set a student password with at least 8 characters.');
      const student = {
        id,
        name: values.name.trim(),
        admissionNumber: '',
        gender: values.gender,
        dateOfBirth: values.dateOfBirth,
        stateOfOrigin: values.stateOfOrigin.trim(),
        className: values.className,
        subjects: studentSubjects,
        parentName: values.parentName.trim(),
        parentPhone: values.parentPhone.trim(),
        status: 'Active',
      };
      const provisioned = await provisionSchoolMember({
        role: 'student',
        name: student.name,
        className: student.className,
        gender: student.gender,
        dateOfBirth: student.dateOfBirth,
        stateOfOrigin: student.stateOfOrigin,
        parentName: student.parentName,
        parentPhone: student.parentPhone,
        subjects: student.subjects,
        avatarDataUri: values.avatarDataUri || '',
        password: values.password,
        workspaceRecord: student,
      });
      student.admissionNumber = String(provisioned.admissionNumber || '').trim().toUpperCase();
      if (!student.admissionNumber) throw new Error('The student account was created, but the matric number was not returned. Contact your administrator before retrying.');
      student.authUid = provisioned.authUserId;
      student.avatarUrl = provisioned.avatarUrl || '';
      updated.students = [...workspace.students, student];
    } else if (kind === 'teacher' || kind === 'parent') {
      const email = values.email.trim().toLowerCase();
      if (!values.name.trim()) throw new Error('Full name is required.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
      if (values.password.length < 8) throw new Error('Set a temporary password with at least 8 characters.');
      const classIds = Array.isArray(values.classIds) ? values.classIds : [];
      if (kind === 'teacher' && !classIds.length) throw new Error('Assign the teacher to at least one class.');
      const studentAdmissionNumbers = kind === 'parent'
        ? (Array.isArray(values.studentAdmissionNumbers) ? values.studentAdmissionNumbers : []).map((number) => number.trim().toUpperCase())
        : [];
      const subjects = kind === 'teacher' && Array.isArray(values.subjects) ? values.subjects : [];
      if (kind === 'teacher' && values.teacherType === 'subject' && !subjects.length) throw new Error('Choose at least one subject for this subject teacher.');
      if (kind === 'parent' && !studentAdmissionNumbers.length) throw new Error('Select at least one student for this parent account.');
      if (kind === 'parent' && studentAdmissionNumbers.some((number) => !workspace.students.some((student) => student.admissionNumber.toUpperCase() === number))) throw new Error('One or more selected students could not be found in the school register.');
      const staffId = `TCH-${id.split('-').at(-1).toUpperCase()}`;
      const teacherType = values.teacherType === 'subject' ? 'subject' : 'class';
      const staffMember = {
        id,
        authUid: id,
        staffId,
        name: values.name.trim(),
        email,
        phone: values.phone.trim(),
        studentAdmissionNumber: studentAdmissionNumbers[0] || '',
        studentAdmissionNumbers,
        role: kind,
        status: 'Active',
        classIds,
        teacherType,
        subjects: teacherType === 'subject' ? subjects : [],
        subject: teacherType === 'subject' ? subjects[0] || '' : '',
      };
      const provisioned = await provisionSchoolMember({
        role: kind,
        name: staffMember.name,
        email,
        phone: staffMember.phone,
        password: values.password,
        staffId: kind === 'teacher' ? staffId : undefined,
        teacherType,
        subject: staffMember.subject,
        subjects: staffMember.subjects,
        className: classIds.length ? classLabel(workspace.classes.find((item) => item.id === classIds[0]) || {}) : '',
        classIds: staffMember.classIds,
        linkedStudentAdmissionNumber: studentAdmissionNumbers[0] || '',
        linkedStudentAdmissionNumbers: studentAdmissionNumbers,
        workspaceRecord: staffMember,
      });
      staffMember.authUid = provisioned.authUserId;
      if (kind === 'teacher') idCard = { type: 'Teacher', person: staffMember, identifier: staffId };
      updated.staff = [...workspace.staff, staffMember];
    } else if (kind === 'class') {
      if (!CLASS_LEVELS[values.stage]?.includes(values.name)) throw new Error('Choose a class name from the selected school section.');
      if (values.stage === 'Senior Secondary' && !['Science', 'Art', 'Commercial'].includes(values.track)) throw new Error('Choose a Science, Art, or Commercial stream for senior secondary.');
      const schoolClass = { id, name: values.name, stage: values.stage, track: values.track, arm: values.arm.trim(), capacity: Number(values.capacity) || 0, status: 'Active' };
      if (workspace.classes.some((item) => classLabel(item) === classLabel(schoolClass))) throw new Error('This class and stream already exist. Choose another arm or edit the existing class.');
      updated.classes = [...workspace.classes, schoolClass];
    } else if (kind === 'announcement') {
      if (!values.title.trim() || !values.message.trim()) throw new Error('Announcement title and message are required.');
      const announcement = {
        id,
        title: values.title.trim(),
        message: values.message.trim(),
        audience: '',
        audienceRoles: values.audienceRoles,
        audienceClassIds: values.audienceClassIds,
        date: now,
      };
      announcement.audience = audienceDescription(announcement, workspace);
      updated.announcements = [announcement, ...workspace.announcements];
    } else if (kind === 'payment') {
      const parent = workspace.staff.find((item) => item.role === 'parent'
        && String(item.authUid || item.id || '') === String(values.parentAuthUid || ''));
      const linkedAdmissions = Array.isArray(parent?.studentAdmissionNumbers)
        ? parent.studentAdmissionNumbers
        : parent?.studentAdmissionNumber ? [parent.studentAdmissionNumber] : [];
      const linkedStudents = workspace.students.filter((student) => linkedAdmissions.some((admission) => (
        String(admission || '').trim().toUpperCase() === String(student.admissionNumber || '').trim().toUpperCase()
      )));
      const amount = Number(values.amount);
      if (!parent) throw new Error('Select a parent account so the receipt can appear on their dashboard.');
      if (!values.category.trim() || !Number.isFinite(amount) || amount <= 0) {
        throw new Error('Enter a fee category and an amount greater than zero.');
      }
      const studentAdmissionNumber = String(linkedAdmissions[0] || '').trim().toUpperCase();
      paymentReceipt = {
        id,
        receiptNumber: `EM-${now.replace(/-/g, '')}-${id.slice(-6).toUpperCase()}`,
        payerName: values.payerName?.trim() || parent.name,
        parentName: parent.name,
        parentAuthUid: String(parent.authUid || parent.id),
        studentAdmissionNumber,
        studentAdmissionNumbers: linkedAdmissions,
        studentName: linkedStudents.map((student) => student.name).join(', '),
        className: linkedStudents.length === 1 ? linkedStudents[0].className || '' : '',
        category: values.category.trim(),
        amount,
        currency: workspace.profile.currency || 'NGN',
        method: values.method || 'Transfer',
        date: now,
        status: 'Recorded',
        recordedBy: user.name,
      };
      updated.payments = [paymentReceipt, ...workspace.payments];
    } else if (kind === 'event') {
      if (!values.title.trim() || !values.date) throw new Error('Event or deadline and date are required.');
      let flyerUrl = '';
      if (values.flyerFile) {
        flyerUrl = await uploadEventFlyer(user.schoolId, values.flyerFile);
      }
      const newEvent = {
        id,
        title: values.title.trim(),
        date: values.date,
        type: values.type || 'Event',
        flyerUrl,
        audienceRoles: values.audienceRoles,
        audienceClassIds: values.audienceClassIds,
      };
      updated.events = [newEvent, ...workspace.events];
    } else if (kind === 'period') {
      if (!WEEK_DAYS.includes(values.day) || !Array.isArray(values.periods) || !values.periods.length) {
        throw new Error('Choose a day and add at least one class period.');
      }
      const teacherProfile = user.role === 'teacher'
        ? workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email)
        : null;
      const newPeriods = values.periods.map((period) => {
        const schoolClass = workspace.classes.find((item) => item.id === period.classId);
        const periodType = TIMETABLE_PERIOD_TYPES.includes(period.periodType) ? period.periodType : 'Lesson';
        const subject = String(period.customSubject || period.subject || '').trim();
        if (!schoolClass || !period.startTime || !period.endTime || ((periodType === 'Lesson' || periodType === 'Extra-curricular subject' || periodType === 'School activity' || periodType === 'Other') && !subject)) {
          throw new Error('Every timetable entry needs a class, period type, start time, and end time. Lessons, extra-curricular entries, school activities, and custom entries also need a subject or activity name.');
        }
        if (period.endTime <= period.startTime) throw new Error('Each period end time must be after its start time.');
        if (teacherProfile && !teacherProfile.classIds?.includes(schoolClass.id)) {
          throw new Error('A class teacher can only update timetable periods for assigned classes.');
        }
        return {
          id: createId(),
          classId: schoolClass.id,
          className: classLabel(schoolClass),
          day: values.day,
          periodType,
          subject: ['Lesson', 'Extra-curricular subject', 'School activity', 'Other'].includes(periodType) ? subject : periodType,
          teacherName: String(period.teacherName || '').trim(),
          startTime: period.startTime,
          endTime: period.endTime,
          ...(teacherProfile ? { createdBy: user.uid, teacherName: teacherProfile.name || user.name } : {}),
        };
      });
      const combinedPeriods = newPeriods;
      for (let index = 0; index < combinedPeriods.length; index += 1) {
        for (let nextIndex = index + 1; nextIndex < combinedPeriods.length; nextIndex += 1) {
          const first = combinedPeriods[index];
          const second = combinedPeriods[nextIndex];
          if (first.classId === second.classId && first.startTime < second.endTime && second.startTime < first.endTime) {
            throw new Error(`Periods for ${first.className} overlap on ${values.day}. Adjust the times before saving.`);
          }
        }
      }
      updated.classTimetable = user.role === 'admin'
        ? [...workspace.classTimetable.filter((period) => period.day !== values.day), ...newPeriods]
        : [
          ...workspace.classTimetable.filter((period) => !(period.createdBy === user.uid && period.day === values.day)),
          ...newPeriods,
        ];
    } else if (kind === 'assessment') {
      if (!values.classId || !values.title.trim() || !values.date || !values.subject.trim()) throw new Error('Complete the assessment details.');
      const teacher = workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
      if (!teacher?.classIds?.includes(values.classId)) throw new Error('You can only schedule assessments for your assigned classes.');
      updated.scheduledAssessments = [...workspace.scheduledAssessments, { id, classId: values.classId, title: values.title.trim(), kind: values.kind || 'Test', date: values.date, subject: values.subject.trim(), startTime: values.startTime || '', durationMinutes: Number(values.durationMinutes) || 0, createdBy: user.uid, teacherName: user.name }];
    } else if (kind === 'cbtExam') {
      if (!values.classId || !values.title.trim() || !values.subject.trim() || !values.startDate || !values.endDate) {
        throw new Error('Complete the CBT exam details, including the start and end dates.');
      }
      if (!['CA', 'Exam'].includes(values.assessmentType)) throw new Error('Choose whether this CBT is for CA or Exam.');
      validateCbtExamDates(values.startDate, values.endDate);
      validateCbtExamDuration(values.durationMinutes);
      const teacher = workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
      if (!teacher?.classIds?.includes(values.classId)) throw new Error('You can only create CBT exams for your assigned classes.');
      const questions = validateCbtQuestions(values.questions);
      const schoolClass = workspace.classes.find((item) => item.id === values.classId);
      const examData = {
        classId: values.classId, className: classLabel(schoolClass || {}),
        title: values.title.trim(), subject: values.subject.trim(),
        assessmentType: values.assessmentType,
        questions, createdBy: user.uid, teacherName: user.name,
        startDate: values.startDate, endDate: values.endDate,
        startTime: values.startTime,
        startAt: createCbtScheduledStartAt(values.startDate, values.startTime),
        endAt: createCbtAvailabilityEndAt(values.endDate),
        durationMinutes: Number(values.durationMinutes),
      };
      if (values.examId) {
        const existingExam = workspace.cbtExams.find((exam) => exam.id === values.examId && exam.createdBy === user.uid);
        if (!existingExam) throw new Error('This exam is no longer available for editing. Refresh the CBT page and try again.');
        const wasRejected = existingExam.approvalStatus === 'rejected';
        updated.cbtExams = workspace.cbtExams.map((exam) => exam.id === existingExam.id ? {
          ...exam,
          ...examData,
          approvalStatus: wasRejected ? 'pending' : existingExam.approvalStatus || 'approved',
          submittedAt: wasRejected ? new Date().toISOString() : existingExam.submittedAt,
        } : exam);
      } else {
        updated.cbtExams = [...workspace.cbtExams, {
          id, ...examData,
          approvalStatus: 'pending', submittedAt: new Date().toISOString(),
        }];
      }
    }
    await persistWorkspace(updated);
    setModal('');
    if (kind === 'cbtExam') setEditingCbtExam(null);
    if (idCard) setGeneratedIdCard(idCard);
    if (paymentReceipt) setSelectedPaymentReceipt(paymentReceipt);
    setNotice(kind === 'student'
      ? 'Student added. The ID card will be available to the administrator after a parent has viewed it.'
      : kind === 'payment' ? `Payment recorded. Receipt ${paymentReceipt.receiptNumber} generated.`
        : kind === 'cbtExam' ? values.examId
          ? 'CBT exam changes saved.'
          : 'CBT exam submitted to the administrator for approval.'
          : `${kind === 'period' ? 'Timetable period' : kind[0].toUpperCase() + kind.slice(1)} saved.`);
  };

  const bulkAddStudents = async (rows, onProgress) => {
    if (!['admin', 'teacher'].includes(user.role)) {
      throw new Error('Only school administrators and class teachers can add students in bulk.');
    }
    const teacherProfile = user.role === 'teacher'
      ? workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email)
      : null;
    if (user.role === 'teacher' && teacherProfile?.teacherType !== 'class') {
      throw new Error('Only class teachers can add students.');
    }

    const added = [];
    const failed = [];
    for (let index = 0; index < rows.length; index += 1) {
      const { rowNumber, ...values } = rows[index];
      try {
        const schoolClass = workspace.classes.find((item) =>
          classLabel(item).trim().toLowerCase() === String(values.className || '').trim().toLowerCase());
        if (!schoolClass) throw new Error('The selected class is no longer available.');
        if (teacherProfile && !(teacherProfile.classIds || []).includes(schoolClass.id)) {
          throw new Error('You can only add students to your assigned classes.');
        }
        const student = {
          id: createId(),
          name: values.name,
          admissionNumber: '',
          gender: values.gender,
          dateOfBirth: values.dateOfBirth,
          stateOfOrigin: values.stateOfOrigin,
          className: classLabel(schoolClass),
          subjects: values.subjects,
          parentName: values.parentName,
          parentPhone: values.parentPhone,
          status: 'Active',
        };
        const provisioned = await provisionSchoolMember({
          role: 'student',
          name: student.name,
          className: student.className,
          gender: student.gender,
          dateOfBirth: student.dateOfBirth,
          stateOfOrigin: student.stateOfOrigin,
          parentName: student.parentName,
          parentPhone: student.parentPhone,
          subjects: student.subjects,
          password: values.password,
          avatarDataUri: '',
          allowMissingStudentPhoto: true,
          workspaceRecord: student,
        });
        student.admissionNumber = String(provisioned.admissionNumber || '').trim().toUpperCase();
        if (!student.admissionNumber) {
          throw new Error('The account was created, but no admission number was returned. Contact your administrator before retrying.');
        }
        student.authUid = provisioned.authUserId;
        student.avatarUrl = provisioned.avatarUrl || '';
        student.email = '';
        added.push(student);
      } catch (error) {
        if (error instanceof Error && error.message === 'Upload a profile photo for the student.') {
          throw new Error('Bulk import supports students without photos, but the deployed provision-school-member Edge Function is outdated. Deploy the current Supabase function, then retry the import.');
        }
        failed.push({
          rowNumber,
          name: values.name || 'Unnamed student',
          message: error instanceof Error ? error.message : 'Could not create this student.',
        });
      } finally {
        onProgress?.(index + 1);
      }
    }

    let cacheSaved = true;
    if (added.length) {
      const updated = { ...workspace, students: [...workspace.students, ...added] };
      setWorkspace(updated);
      cacheSaved = Boolean(await persistLocalWorkspace(user, updated));
    }
    return {
      created: added.map(({ name, admissionNumber, id }) => ({ name, admissionNumber, id })),
      failed,
      cacheSaved,
    };
  };

  const markAttendance = async (student, status, date = todayKey()) => {
    const teacher = user.role === 'teacher' && workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
    const studentClass = workspace.classes.find((item) => classLabel(item).trim().toLowerCase() === String(student.className || '').trim().toLowerCase());
    if (!teacher || teacher.teacherType !== 'class' || !studentClass || !teacher.classIds?.includes(studentClass.id)) {
      setNotice('Only a class teacher can record attendance for students in their assigned classes.');
      return;
    }
    const record = { id: createId(), studentId: student.id, studentName: student.name, admissionNumber: student.admissionNumber, date, status, markedAt: new Date().toISOString(), teacherId: user.uid };
    const attendance = workspace.attendance.filter((item) => !(item.kind !== 'staff' && item.kind !== 'classroom' && item.studentId === student.id && item.date === date));
    try {
      await persistWorkspace({ ...workspace, attendance: [...attendance, record] });
      setNotice(`${student.name}: ${status.toLowerCase()} attendance saved.`);
    } catch (error) {
      setNotice(`Could not save attendance. ${error instanceof Error ? error.message : 'Please try again.'}`);
    }
  };

  const markClassroomAttendance = async (student, status, date, classId, subject) => {
    const teacher = user.role === 'teacher' && workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
    const schoolClass = workspace.classes.find((item) => item.id === classId);
    if (!teacher || teacher.teacherType !== 'subject' || !teacher.classIds?.includes(classId)
      || !teacher.subjects?.includes(subject) || !schoolClass
      || classLabel(schoolClass).trim().toLowerCase() !== String(student.className || '').trim().toLowerCase()) {
      setNotice('Only a subject teacher can record classroom attendance for their assigned class and subject.');
      return;
    }
    const record = {
      id: createId(),
      kind: 'classroom',
      studentId: student.id,
      studentName: student.name,
      admissionNumber: student.admissionNumber,
      classId,
      className: classLabel(schoolClass),
      subject,
      date,
      status,
      markedAt: new Date().toISOString(),
      teacherId: user.uid,
    };
    const attendance = workspace.attendance.filter((item) => !(
      item.kind === 'classroom'
      && item.studentId === student.id
      && item.classId === classId
      && item.subject === subject
      && item.date === date
    ));
    try {
      await persistWorkspace({ ...workspace, attendance: [...attendance, record] });
      setNotice(`${student.name}: ${subject} classroom attendance saved.`);
    } catch (error) {
      setNotice(`Could not save classroom attendance. ${error instanceof Error ? error.message : 'Please try again.'}`);
    }
  };

  const markStaffAttendance = async (staffMember, status, date = todayKey()) => {
    const record = { id: createId(), kind: 'staff', staffId: staffMember.authUid || staffMember.id, staffName: staffMember.name, date, status, markedAt: new Date().toISOString(), markedBy: user.uid };
    const attendance = workspace.attendance.filter((item) => !(item.kind === 'staff' && item.staffId === record.staffId && item.date === date));
    try {
      await persistWorkspace({ ...workspace, attendance: [...attendance, record] });
      setNotice(`${staffMember.name}: ${status.toLowerCase()} staff attendance saved.`);
    } catch (error) {
      setNotice(`Could not save teacher attendance. ${error instanceof Error ? error.message : 'Please try again.'}`);
    }
  };

  const saveSettings = async (event, logoDataUri, adminSignatureFile) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const profile = {
      ...workspace.profile,
      schoolName: String(form.get('schoolName') || '').trim(),
      schoolCode: String(form.get('schoolCode') || '').trim().toUpperCase(),
      phone: String(form.get('phone') || '').trim(),
      address: String(form.get('address') || '').trim(),
      session: String(form.get('session') || ''),
      term: String(form.get('term') || ''),
      currency: String(form.get('currency') || 'NGN'),
      reportCardTemplate: String(form.get('reportCardTemplate') || 'academic-blue'),
      reportCardAccent: String(form.get('reportCardAccent') || '#0752A0'),
      reportCardMotto: String(form.get('reportCardMotto') || '').trim(),
      logoDataUri,
    };
    if (!profile.schoolName) { setNotice('School name is required.'); return; }
    if (!/^[A-Z0-9]{2,8}\/\d{4}\/\d{4}$/.test(profile.schoolCode)) { setNotice('School code must use the format EJS/2000/0001.'); return; }
    try {
      if (adminSignatureFile) {
        if (workspace.profile.adminSignatureUnavailable) {
          throw new Error(ADMIN_SIGNATURE_SCHEMA_MESSAGE);
        }
        profile.adminSignatureUrl = await uploadSchoolAdminSignature(user.schoolId, adminSignatureFile);
      }
      await updateSchoolProfile(profile);
      const storedProfile = { ...profile };
      delete storedProfile.adminSignatureUnavailable;
      await persistWorkspace({ ...workspace, profile: storedProfile });
      setNotice('School profile saved.');
    } catch (error) {
      setNotice(`Could not save the school profile. ${error instanceof Error ? error.message : 'Please try again.'}`);
    }
  };

  const saveFinancePricing = async ({ idCardPrice, resultAccessPrice }) => {
    if (user.role !== 'admin') throw new Error('Only a school administrator can change student access prices.');
    await persistWorkspace({
      ...workspace,
      profile: { ...workspace.profile, idCardPrice, resultAccessPrice },
    });
    setNotice('Student access prices saved.');
  };

  const removeMember = async (member, role) => {
    if (user.role !== 'admin') throw new Error('Only a school administrator can remove school members.');
    const memberLabel = role === 'student' ? 'student' : role === 'teacher' ? 'teacher' : 'parent';
    if (!window.confirm(`Permanently delete ${member.name}'s ${memberLabel} account? This cannot be undone.`)) return;
    try {
      await deleteSchoolMember({ authUid: member.authUid, memberId: member.id, role });
      const updated = {
        ...workspace,
        students: role === 'student' ? workspace.students.filter((item) => item.id !== member.id) : workspace.students,
        staff: role === 'student' ? workspace.staff : workspace.staff.filter((item) => item.id !== member.id),
        attendance: role === 'student'
          ? workspace.attendance.filter((item) => item.studentId !== member.id)
          : role === 'teacher' ? workspace.attendance.filter((item) => item.staffId !== member.authUid) : workspace.attendance,
        cbtAttempts: role === 'student'
          ? workspace.cbtAttempts.filter((attempt) => attempt.student_id !== member.authUid)
          : workspace.cbtAttempts,
      };
      setWorkspace(updated);
      setNotice(`${memberLabel[0].toUpperCase()}${memberLabel.slice(1)} deleted.`);
    } catch (error) {
      setNotice(`Could not delete the ${memberLabel}. ${error instanceof Error ? error.message : 'Please try again.'}`);
    }
  };

  const saveTeacherProfile = async (profile) => {
    const avatarUrl = profile.avatarFile
      ? await uploadTeacherProfilePhoto(user.schoolId, user.uid, profile.avatarFile)
      : user.avatarUrl || '';
    const teacherSignatureUrl = profile.signatureFile
      ? await uploadTeacherSignature(user.schoolId, user.uid, profile.signatureFile)
      : user.teacherSignatureUrl || '';
    await updateTeacherProfile({ ...profile, avatarUrl, teacherSignatureUrl });
    setUser((current) => ({ ...current, name: profile.name, phone: profile.phone, avatarUrl, teacherSignatureUrl }));
    setWorkspace((current) => ({
      ...current,
      staff: current.staff.map((member) => member.authUid === user.uid
        ? { ...member, name: profile.name, phone: profile.phone, avatarUrl, teacherSignatureUrl }
        : member),
    }));
    setNotice('Your profile was updated.');
    return avatarUrl;
  };

  const changeTeacherPassword = async (password) => {
    if (!supabase) throw new Error('Secure account storage is not configured.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setNotice('Your password was changed.');
  };

  if (authLoading) {
    return <main className="auth-loading-screen" role="status" aria-live="polite"><span className="spinner" />Restoring your school dashboard…</main>;
  }

  if (!user || passwordRecovery) {
    if (!showAuth) {
      return <LandingPage publicSchool={publicSchool} publicSchoolError={publicSchoolError} publicGalleryError={publicGalleryError} publicSchoolLoading={publicSchoolLoading} onRetrySchoolLoad={() => setPublicSchoolReload((current) => current + 1)}
        onRegister={() => { setAuthMode('signUp'); setLoginType('owner'); setAuthError(''); setShowAuth(true); }}
        onLogin={() => { setAuthMode('signIn'); setLoginType('staff'); setAuthError(''); setShowAuth(true); }}
      />;
    }
    return <AuthScreen mode={authMode} setMode={setAuthMode} loginType={loginType} setLoginType={setLoginType} onSubmit={handleAuth} onResendConfirmation={resendConfirmation} pendingConfirmationEmail={pendingConfirmationEmail} resendBusy={resendBusy} error={authError} notice={authNotice} busy={authBusy} supabaseConfigured={supabaseConfigured} onHome={() => setShowAuth(false)} />;
  }

  const schoolName = schoolDisplayName(workspace, user);
  const visibleEvents = visibleWorkspaceItemsForUser(workspace.events, user, workspace);
  const visibleAnnouncements = visibleWorkspaceItemsForUser(workspace.announcements, user, workspace);
  const visibleNotifications = visibleWorkspaceItemsForUser([
    ...workspace.announcements,
    ...workspace.events.map(asEventNotification),
  ], user, workspace)
    .filter((item) => !notificationStates[item.id]?.deletedAt);
  const unreadNotificationCount = visibleNotifications.filter((item) => !notificationStates[item.id]?.readAt).length;
  const cbtActivityIds = getCbtActivityIds(user, workspace);
  const unreadCbtActivityCount = cbtSeenUid === user.uid
    ? cbtActivityIds.filter((id) => !cbtSeenIds.includes(id)).length
    : 0;
  const unreadOpportunityCount = opportunitySeenUid === user.uid
    ? opportunities.filter((item) => !opportunitySeenIds.includes(item.id)).length
    : 0;
  const visibleWorkspace = { ...workspace, announcements: visibleAnnouncements, events: visibleEvents };
  const idCardPrice = Number(workspace.profile.idCardPrice || 0);
  const idCardAccessGranted = paidAccessGrants.some((grant) => grant.feature === 'id_card'
    && String(grant.student_admission_number || '').toUpperCase() === String(user.admissionNumber || '').toUpperCase());
  const openStudentIdCard = async () => {
    const savedStudent = workspace.students.find((item) => item.authUid === user.uid
      || item.admissionNumber?.toUpperCase() === user.admissionNumber?.toUpperCase());
    const student = savedStudent
      ? { ...savedStudent, avatarUrl: savedStudent.avatarUrl || user.avatarUrl || '' }
      : user.role === 'student' && user.admissionNumber ? {
        id: user.id,
        authUid: user.uid,
        name: user.name,
        admissionNumber: user.admissionNumber,
        className: user.className,
        avatarUrl: user.avatarUrl || '',
      } : null;
    if (!student) {
      setNotice('Your student ID card is not available. Ask the school administrator to check your student profile.');
      return;
    }
    if (!idCardAccessGranted) {
      setNotice('Ask your parent or guardian to pay for your ID card before viewing it.');
      return;
    }
    setGeneratedIdCard({ type: 'Student', person: student, identifier: student.admissionNumber });
  };
  const openParentIdCard = async (student) => {
    if (!student) return;
    const childGranted = paidAccessGrants.some((grant) => grant.feature === 'id_card'
      && String(grant.student_admission_number || '').toUpperCase() === String(student.admissionNumber || '').toUpperCase());
    if (!childGranted) {
      await requestAccessPayment('id_card', workspace.profile.term, workspace.profile.session, student.admissionNumber);
      return;
    }
    try {
      await recordParentStudentIdCardView(student.admissionNumber);
    } catch (error) {
      setNotice(`Could not open the ID card. ${error instanceof Error ? error.message : 'Please try again.'}`);
      return;
    }
    setGeneratedIdCard({ type: 'Student', person: student, identifier: student.admissionNumber, allowCredentialReset: true });
  };
  const openAdminStudentIdCard = (student, parentViewed) => {
    if (user.role !== 'admin' || !parentViewed || !student) return;
    setGeneratedIdCard({ type: 'Student', person: student, identifier: student.admissionNumber });
  };
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><span className="school-brand-logo">{workspace.profile.logoDataUri ? <img src={workspace.profile.logoDataUri} alt={`${schoolName} logo`} /> : <span>{schoolName.charAt(0).toUpperCase()}</span>}</span><span className="brand-caption">SCHOOL WORKSPACE</span></div>
        <div className="school-switcher"><span className="school-avatar">{workspace.profile.logoDataUri ? <img src={workspace.profile.logoDataUri} alt={`${schoolName} logo`} /> : <School size={17} />}</span><span className="switcher-text"><strong>{schoolName}</strong><small>{readableRole(user.role)} workspace</small></span><ChevronDown size={16} /></div>
        <nav className="main-nav" aria-label="Main navigation">
          <span className="nav-caption">WORKSPACE</span>
          {visibleNav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-link ${activePage === id ? 'nav-active' : ''}`} onClick={() => navigate(id)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{id === 'updates' && unreadNotificationCount > 0 && <span className="nav-count">{unreadNotificationCount}</span>}{id === 'results' && user.role === 'admin' && pendingResultCount > 0 && <span className="nav-count">{pendingResultCount > 99 ? '99+' : pendingResultCount}</span>}{id === 'cbt' && unreadCbtActivityCount > 0 && <span className="nav-count" aria-label={`${unreadCbtActivityCount} unread CBT updates`}>{unreadCbtActivityCount > 99 ? '99+' : unreadCbtActivityCount}</span>}{id === 'opportunity-hub' && unreadOpportunityCount > 0 && <span className="nav-count" aria-label={`${unreadOpportunityCount} new opportunities`}>{unreadOpportunityCount > 99 ? '99+' : unreadOpportunityCount}</span>}</button>)}
        </nav>
        <div className="sidebar-bottom"><button className="user-card" onClick={signOut}><span className="user-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.name?.slice(0, 1) || 'E'}</span><span className="user-label"><strong>{user.name}</strong><small>{readableRole(user.role)}</small></span><LogOut size={17} /></button></div>
      </aside>
      {mobileNavOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-area">
        <header className="topbar"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button><div className="breadcrumb"><span className="topbar-school-name">{schoolName}</span><span aria-hidden="true">/</span><strong>{NAVIGATION.find((item) => item.id === activePage)?.label || 'Home'}</strong></div><div className="top-actions"><span className="today-label">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span><button className="icon-button notification-button" aria-label={`${unreadNotificationCount} unread notifications`} onClick={() => navigate('updates')}>{unreadNotificationCount > 0 && <span className="notification-count">{unreadNotificationCount}</span>}<Bell size={18} />{unreadNotificationCount > 0 && <i />}</button><span className="top-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.name?.slice(0, 1) || 'E'}</span></div></header>
        <div className="page-scroll"><div className="page-content">
          {!onlineState && <div className="offline-status-banner" role="status"><span><i /> Offline mode</span><small>Cached school records remain available. Pending changes will sync automatically.</small></div>}
          {notice && <div className="notice-banner"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
          {activePage === 'opportunity-hub' && <OpportunityHubPage user={user} opportunities={opportunities} loading={opportunitiesLoading} error={opportunitiesError} onPublish={handlePublishOpportunity} onDelete={handleDeleteOpportunity} />}
          {activePage === 'home' && (user.role === 'super-admin'
            ? <SuperAdminDashboard onNavigate={navigate} />
            : <HomePage user={user} workspace={visibleWorkspace} onNavigate={navigate} onAdd={(kind) => setModal(kind)} onStudentIdCard={openStudentIdCard} onParentIdCard={openParentIdCard} onViewPaymentReceipt={setSelectedPaymentReceipt} idCardAccessGranted={idCardAccessGranted} idCardPrice={idCardPrice} idCardGrants={paidAccessGrants} accessBusy={accessPaymentBusy === 'id_card'} />)}
          {activePage === 'ai-companion' && <Panel title="My AI Companion" className="table-panel"><EmptyState title="Temporarily unavailable" text="The AI Companion is locked for now. It will be available again when the school reopens access." /></Panel>}
          {activePage === 'calendar' && <CalendarPage user={user} events={visibleEvents} onAdd={() => setModal('event')} />}
          {activePage === 'people' && <PeoplePage workspace={workspace} query={query} setQuery={setQuery} user={user} onAdd={(kind) => setModal(kind)} onBulkAdd={bulkAddStudents} onViewStudentIdCard={openAdminStudentIdCard} onUpdate={async (member) => {
            await updateSchoolMember(member);
            setWorkspace((current) => ({
              ...current,
              staff: current.staff.map((item) => item.authUid === member.authUid || item.id === member.memberId
                ? {
                    ...item,
                    name: member.name,
                    phone: member.phone,
                    ...(member.role === 'teacher' ? {
                      teacherType: member.teacherType,
                      classIds: member.classIds,
                      subjects: member.subjects,
                      subject: member.subjects[0] || '',
                    } : member.role === 'parent' ? {
                      studentAdmissionNumbers: member.linkedStudentAdmissionNumbers,
                      studentAdmissionNumber: member.linkedStudentAdmissionNumbers[0] || '',
                    } : {}),
                  }
                : item),
            }));
            setNotice('Profile updated successfully.');
          }} onDelete={removeMember} />}
          {activePage === 'classes' && <ClassesPage workspace={workspace} onAdd={() => setModal('class')} />}
          {activePage === 'attendance' && <AttendancePage workspace={workspace} user={user} onMark={markAttendance} onMarkClassroom={markClassroomAttendance} onMarkStaff={markStaffAttendance} />}
          {activePage === 'schedule' && <SchedulePage workspace={workspace} onAdd={(kind, day) => { if (kind === 'period') setTimetableModalDay(day || 'Monday'); setModal(kind); }} user={user} />}
          {activePage === 'scheme' && user.role !== 'parent' && <SchemeOfWorkPage />}
          {activePage === 'cbt' && <CbtPage workspace={workspace} user={user} onAdd={() => { setEditingCbtExam(null); setModal('cbtExam'); }} onEdit={(exam) => { setEditingCbtExam(exam); setModal('cbtExam'); }} onStart={(exam) => startCbtAttempt(exam.id)} onReview={async (exam, decision) => {
            const reviewed = await reviewCbtExam(exam.id, decision);
            setWorkspace((current) => ({
              ...current,
              cbtExams: current.cbtExams.map((item) => item.id === reviewed.id
                ? { ...item, approvalStatus: reviewed.approvalStatus, reviewedAt: reviewed.reviewedAt }
                : item),
            }));
            setNotice(decision === 'approved'
              ? `${exam.title} approved and is now available to ${exam.className}.`
              : `${exam.title} rejected. The request has been removed from the approval queue.`);
          }} onSubmit={async (exam, answers) => {
            const result = await submitCbtAttempt(exam.id, answers);
            setWorkspace((current) => ({ ...current, cbtAttempts: [...current.cbtAttempts, { exam_id: exam.id, student_name: user.name, score: result.score, total_questions: result.totalQuestions, submitted_at: result.submittedAt }] }));
            setNotice(result.broadsheet
              ? `Exam submitted. Score: ${result.score}/${result.totalQuestions}. ${result.broadsheet.assessmentType} result ${result.broadsheet.score}/${result.broadsheet.maximum} recorded in the class broadsheet and sent for administrator approval.`
              : `Exam submitted. Score: ${result.score}/${result.totalQuestions}.`);
          }} />}
          {activePage === 'results' && <ResultsPage user={user} workspace={workspace} accessGrants={paidAccessGrants} accessLoading={accessStatusLoading} accessBusy={accessPaymentBusy === 'results'} onPayAccess={requestAccessPayment} />}
          {activePage === 'updates' && <UpdatesPage workspace={workspace} user={user} onAdd={(kind) => setModal(kind)} notificationStates={notificationStates} notificationBusy={notificationBusy} onNotificationAction={changeNotificationState} />}
          {activePage === 'finance' && <FinancePage workspace={workspace} user={user} onAdd={(kind) => setModal(kind)} onSavePricing={saveFinancePricing} onViewReceipt={setSelectedPaymentReceipt} />}
          {activePage === 'reports' && <ReportsPage workspace={workspace} />}
          {activePage === 'settings' && (user.role === 'teacher'
            ? <TeacherSettingsPage user={user} onSaveProfile={saveTeacherProfile} onChangePassword={changeTeacherPassword} />
            : ['student', 'parent'].includes(user.role)
              ? <StudentParentSettingsPage user={user} workspace={workspace} onUpdate={updateSchoolMember} onChangePassword={changeTeacherPassword} onWorkspaceUpdated={setWorkspace} />
            : <><SettingsPage workspace={workspace} onSubmit={saveSettings} user={user} /><SchoolGallerySettings user={user} /></>)}
          {activePage === 'access' && user.role === 'super-admin' && <SuperAdminDashboard showAllSchools />}
          {activePage === 'platform-users' && user.role === 'super-admin' && <PlatformUsersPage />}
          {activePage === 'platform-audit' && user.role === 'super-admin' && <PlatformAuditPage />}
          {activePage === 'platform-settings' && user.role === 'super-admin' && <PlatformSettingsPage />}
        </div></div>
      </main>
      {modal && <RecordModal key={editingCbtExam?.id || `new-${modal}`} kind={modal} workspace={workspace} user={user} initialDay={timetableModalDay} initialExam={editingCbtExam} onClose={() => { setEditingCbtExam(null); setModal(''); }} onSave={addRecord} />}
      {generatedIdCard && <IdCardDialog card={generatedIdCard} workspace={workspace} onClose={() => setGeneratedIdCard(null)} onGenerateStudentCredentials={generateStudentLoginCredentials} />}
      {selectedPaymentReceipt && <PaymentReceiptDialog payment={selectedPaymentReceipt} workspace={workspace} onClose={() => setSelectedPaymentReceipt(null)} />}
    </div>
  );
}

function PasswordInput({ label, ...inputProps }) {
  const [visible, setVisible] = useState(false);
  const VisibilityIcon = visible ? EyeOff : Eye;
  return <label className="password-field">{label}<span className="password-input-control"><input {...inputProps} type={visible ? 'text' : 'password'} /><button type="button" className="password-visibility-toggle" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} title={`${visible ? 'Hide' : 'Show'} password`} onClick={() => setVisible((current) => !current)}><VisibilityIcon size={16} /></button></span></label>;
}

function AuthScreen({ mode, setMode, loginType, setLoginType, onSubmit, onResendConfirmation, pendingConfirmationEmail, resendBusy, error, notice, busy, supabaseConfigured, onHome }) {
  const isSignUp = mode === 'signUp';
  const isForgotPassword = mode === 'forgotPassword';
  const isResetPassword = mode === 'resetPassword';
  const student = loginType === 'student';
  return <main className="auth-layout">
    <section className="auth-story">
      <div className="auth-brand"><img src="/edu-meet-logo.png" alt="Edu-Meet" /></div>
      <div className="story-copy">
        <span className="story-kicker"><i /> YOUR SCHOOL, CONNECTED</span>
        <h1>Every part of school,<br /><em>in sync.</em></h1>
        <p>One calm place for school operations, teaching, and the people who make learning matter.</p>
        <div className="story-points"><span><Users size={17} /> People & classes</span><span><CalendarDays size={17} /> Timetables & attendance</span><span><Bell size={17} /> School updates</span></div>
      </div>
      <div className="story-footer">A simpler school day starts here.</div>
    </section>
    <section className="auth-main">
      <div className="auth-mobile-brand"><img src="/edu-meet-logo.png" alt="Edu-Meet" /></div>
      <button className="auth-back" onClick={onHome}><ArrowLeft size={15} /> Home</button>
      <div className="auth-card">
        <div className="auth-topline">
          <div>
            <span className="eyebrow">{isSignUp ? 'SET UP YOUR SCHOOL' : isForgotPassword ? 'ACCOUNT RECOVERY' : isResetPassword ? 'CHOOSE A NEW PASSWORD' : 'WELCOME BACK'}</span>
            <h2>{isSignUp ? 'Create your school account' : isForgotPassword ? 'Forgot your password?' : isResetPassword ? 'Reset your password' : student ? 'Student sign in' : 'Sign in'}</h2>
            <p>{isSignUp ? 'Create an owner account to set up your school workspace and manage its day-to-day operations.' : isForgotPassword ? 'Enter the email address on your account and we will send a secure reset link.' : isResetPassword ? 'Choose a new password with at least 8 characters.' : student ? 'Use the matric number and password provided by your school to continue to your learning workspace.' : 'Sign in to continue to your school workspace.'}</p>
          </div>
          <div className="auth-mark"><GraduationCap size={22} /></div>
        </div>
        {!isSignUp && !isForgotPassword && !isResetPassword && <div className="login-tabs" role="tablist" aria-label="Account type">
          <button className={loginType === 'staff' ? 'selected' : ''} onClick={() => setLoginType('staff')}>Staff & parents</button>
          <button className={student ? 'selected' : ''} onClick={() => setLoginType('student')}>Students</button>
          <button className={loginType === 'owner' ? 'selected' : ''} onClick={() => { setLoginType('owner'); setMode('signUp'); }}>Admin / Owner</button>
        </div>}
        <form className="auth-form" onSubmit={onSubmit}>
          {isSignUp && <label>Full name<input name="name" autoComplete="name" placeholder="Enter your full name" required /></label>}
          {isSignUp && <label>School name<input name="schoolName" placeholder="Enter your school name" required /></label>}
          {isSignUp && <label>School code<input name="schoolCode" placeholder="e.g. EJS/2000/0001" pattern="[A-Za-z0-9]{2,8}/[0-9]{4}/[0-9]{4}" title="Use the format EJS/2000/0001" required /></label>}
          {!isResetPassword && (student && !isForgotPassword ? <label>Matric number<input name="admissionNumber" autoCapitalize="characters" placeholder="Enter the matric number on your ID card" required /></label> : <label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>)}
          {!isForgotPassword && <PasswordInput label={isResetPassword ? 'New password' : 'Password'} name="password" autoComplete={isSignUp || isResetPassword ? 'new-password' : 'current-password'} placeholder="At least 8 characters" minLength="8" required />}
          {(isSignUp || isResetPassword) && <PasswordInput label="Confirm password" name="confirmPassword" autoComplete="new-password" placeholder="Re-enter your password" minLength="8" required />}
          {error && <div className="form-alert" role="alert">{error}</div>}
          {notice && <div className="form-notice">{notice}</div>}
          {isSignUp && pendingConfirmationEmail && <button type="button" className="text-link" onClick={onResendConfirmation} disabled={resendBusy}>{resendBusy ? 'Requesting email…' : 'Resend confirmation email'}</button>}
          {!isSignUp && !isForgotPassword && !isResetPassword && (student
            ? <p className="quiet-empty">Need a new student password? Ask your parent to request login details after unlocking your ID card.</p>
            : <button type="button" className="text-link" onClick={() => setMode('forgotPassword')}>Forgot password?</button>)}
          <button className="button-primary auth-submit" disabled={busy}>{busy ? <><span className="spinner" /> Please wait</> : isSignUp ? 'Create account' : isForgotPassword ? 'Send reset link' : isResetPassword ? 'Update password' : 'Sign in'}<ArrowRight size={17} /></button>
        </form>
        {isSignUp ? <p className="auth-switch">Already have an account? <button onClick={() => { setMode('signIn'); setLoginType('staff'); }}>Back to sign in</button></p> : isForgotPassword || isResetPassword ? <p className="auth-switch"><button onClick={() => setMode('signIn')}>Back to sign in</button></p> : <p className="auth-switch">New to Edu-Meet? <button onClick={() => { setMode('signUp'); setLoginType('owner'); }}>Set up your school</button></p>}
        <div className="local-note"><Shield size={15} /><span>{supabaseConfigured ? 'Authentication and school records are stored securely.' : 'Web preview  ·  Data stays in this browser on this device.'}</span></div>
      </div>
      <footer className="auth-footer">© {new Date().getFullYear()} Edu-Meet <span> · </span> School operations, made simpler</footer>
    </section>
  </main>;
}

function PageHeading({ eyebrow, title, description, actions }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}
function PrimaryButton({ children, onClick, icon: Icon = Plus, secondary = false }) {
  return <button className={secondary ? 'button-secondary' : 'button-primary'} onClick={onClick}>{Icon && <Icon size={16} />}{children}</button>;
}
function EmptyState({ title, text, action, onClick }) {
  return <div className="empty-state"><span className="empty-icon"><BookOpen size={22} /></span><strong>{title}</strong><p>{text}</p>{action && <PrimaryButton onClick={onClick}>{action}</PrimaryButton>}</div>;
}
function MetricCard({ label, value, note, icon: Icon, tone = 'navy' }) {
  return <article className="metric-card"><span className={`metric-icon ${tone}`}><Icon size={18} /></span><span className="metric-label">{label}</span><strong>{value}</strong><small>{note}</small></article>;
}
function Panel({ title, link, onClick, children, className = '' }) {
  return <section className={`panel ${className}`}><div className="panel-heading"><h2>{title}</h2>{link && <button className="text-link" onClick={onClick}>{link}<ArrowRight size={14} /></button>}</div>{children}</section>;
}
function CalendarPage({ user, events, onAdd }) {
  const today = todayKey();
  const sortedEvents = events.filter((event) => event.date).slice().sort((first, second) => first.date.localeCompare(second.date));
  const upcomingEvents = sortedEvents.filter((event) => event.date >= today);
  const pastEvents = sortedEvents.filter((event) => event.date < today).reverse();
  const renderEvents = (items) => <div className="announcement-list">{items.map((event) => (
    <div className="event-row" key={event.id}>
      <span className="event-date"><strong>{new Date(`${event.date}T00:00:00`).getDate()}</strong><small>{new Date(`${event.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</small></span>
      <span><strong>{event.title}</strong><small>{event.type || 'School event'}  ·  {formattedDate(event.date)}</small>{event.flyerUrl && <img className="event-flyer-thumbnail" src={event.flyerUrl} alt={`${event.title} flyer`} />}</span>
    </div>
  ))}</div>;
  return <>
    <PageHeading eyebrow="SCHOOL CALENDAR" title="School calendar" description="View school events and important dates." actions={user.role === 'admin' && <PrimaryButton icon={CalendarDays} onClick={onAdd}>Add event</PrimaryButton>} />
    <Panel title="Upcoming events & deadlines" className="table-panel">
      {upcomingEvents.length ? renderEvents(upcomingEvents) : <EmptyState title="No upcoming events" text="School events and deadlines will appear here when they are added." action={user.role === 'admin' ? 'Add an event' : ''} onClick={onAdd} />}
    </Panel>
    {pastEvents.length > 0 && <Panel title="Past events" className="table-panel">{renderEvents(pastEvents)}</Panel>}
  </>;
}
function SuperAdminDashboard({ showAllSchools = false, onNavigate }) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [query, setQuery] = useState('');
  const [growthMonths, setGrowthMonths] = useState(12);
  const [reloadKey, setReloadKey] = useState(0);
  const [deletingSchoolId, setDeletingSchoolId] = useState('');
  const [changingSchoolId, setChangingSchoolId] = useState('');
  const [selectedSchool, setSelectedSchool] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getPlatformAdminDashboard()
      .then((result) => { if (active) setDashboard(result); })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load the platform dashboard.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  const totals = dashboard?.totals || {};
  const schools = (dashboard?.schools || []).filter((school) =>
    `${school.name || ''} ${school.schoolCode || ''} ${school.city || ''} ${school.state || ''} ${school.country || ''}`.toLowerCase().includes(query.trim().toLowerCase())
  );
  const visibleSchools = showAllSchools ? schools : schools.slice(0, 5);
  const growth = (dashboard?.growth || []).slice(-growthMonths);
  const growthMaximum = Math.max(1, ...growth.map((month) => Math.max(month.schools, month.staff, month.students, month.parents)));
  const growthSeries = [
    { key: 'schools', label: 'Schools', color: '#0E72B8' },
    { key: 'staff', label: 'Staff', color: '#4B8F16' },
    { key: 'students', label: 'Students', color: '#D99B22' },
    { key: 'parents', label: 'Parents', color: '#B44E42' },
  ];
  const handleDeleteSchool = async (school) => {
    if (String(school.status || '').trim().toLowerCase() !== 'inactive' || deletingSchoolId) return;
    const confirmed = window.confirm(
      `Permanently delete ${school.name || 'this school'}${school.schoolCode ? ` (${school.schoolCode})` : ''}?\n\nThis permanently removes the school, its records, and its member accounts. This cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingSchoolId(school.id);
    setActionNotice('');
    try {
      await deleteInactivePlatformSchool(school.id);
      setActionNotice(`${school.name || 'School'} and its data were permanently deleted.`);
      setReloadKey((key) => key + 1);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the inactive school.');
    } finally {
      setDeletingSchoolId('');
    }
  };
  const handleChangeSchoolStatus = async (school, status) => {
    if (changingSchoolId) return;
    const reason = window.prompt(`Reason for ${status === 'suspended' ? 'suspending' : 'changing'} ${school.name || 'this school'}?`) || '';
    if (reason === null) return;
    setChangingSchoolId(school.id);
    setActionNotice('');
    try {
      await setPlatformSchoolStatus(school.id, status, reason);
      setActionNotice(`${school.name || 'School'} is now ${status}.`);
      setReloadKey((key) => key + 1);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Could not update the school status.');
    } finally {
      setChangingSchoolId('');
    }
  };

  return <>
    <PageHeading
      eyebrow="PLATFORM ADMINISTRATION"
      title={showAllSchools ? 'Schools' : 'Platform dashboard'}
      description={showAllSchools ? 'View schools and their registered community at a glance.' : 'Monitor school enrollment across Edu-Meet.'}
      actions={!showAllSchools && <PrimaryButton onClick={() => onNavigate('access')}>View all schools</PrimaryButton>}
    />
    <div className="metric-grid">
      <MetricCard label="Total schools" value={Number(totals.schools || 0).toLocaleString()} note="All registered schools" icon={School} tone="blue" />
      <MetricCard label="Active schools" value={Number(totals.activeSchools || 0).toLocaleString()} note="Currently operating" icon={School} tone="green" />
      <MetricCard label="Suspended schools" value={Number(totals.suspendedSchools || 0).toLocaleString()} note="Access suspended" icon={Shield} tone="coral" />
      <MetricCard label="Pending schools" value={Number(totals.pendingSchools || 0).toLocaleString()} note="Awaiting approval" icon={School} tone="amber" />
      <MetricCard label="Total staff" value={Number(totals.staff || 0).toLocaleString()} note="School admins and teachers" icon={Users} tone="green" />
      <MetricCard label="Total students" value={Number(totals.students || 0).toLocaleString()} note="Across all registered schools" icon={GraduationCap} tone="amber" />
      <MetricCard label="Total parents" value={Number(totals.parents || 0).toLocaleString()} note="Across all registered schools" icon={Users} tone="coral" />
      <MetricCard label="School administrators" value={Number(totals.schoolAdmins || 0).toLocaleString()} note="Across all registered schools" icon={Shield} tone="blue" />
      <MetricCard label="Platform users" value={Number(totals.platformUsers || 0).toLocaleString()} note="Unique registered accounts" icon={Users} tone="green" />
      <MetricCard label="Active subscriptions" value={Number(totals.activeSubscriptions || 0).toLocaleString()} note="Currently active plans" icon={CreditCard} tone="blue" />
      <MetricCard label="Expired subscriptions" value={Number(totals.expiredSubscriptions || 0).toLocaleString()} note="Past expiry date or marked expired" icon={CreditCard} tone="coral" />
      <MetricCard label="New schools this month" value={Number(totals.newSchoolsThisMonth || 0).toLocaleString()} note="Registered since month start" icon={Plus} tone="amber" />
    </div>
    {!showAllSchools && <Panel title="Platform growth" className="platform-growth-panel">
      <div className="platform-growth-toolbar">
        <div className="platform-growth-legend">{growthSeries.map((series) => <span key={series.key}><i style={{ backgroundColor: series.color }} />{series.label}</span>)}</div>
        <label className="platform-growth-period">Period<select value={growthMonths} onChange={(event) => setGrowthMonths(Number(event.target.value))}><option value={3}>Last 3 months</option><option value={6}>Last 6 months</option><option value={12}>Last 12 months</option></select></label>
      </div>
      {growth.length ? <div className="platform-growth-chart">
        <svg viewBox="0 0 720 220" preserveAspectRatio="none" role="img" aria-label={`Monthly school and community registrations for the last ${growth.length} months`}>
          <line x1="20" y1="185" x2="700" y2="185" stroke="#E8EDF2" />
          {growth.map((month, monthIndex) => {
            const groupWidth = 680 / growth.length;
            const barWidth = Math.min(10, groupWidth / 6);
            const seriesGap = barWidth + 3;
            const groupX = 20 + monthIndex * groupWidth + (groupWidth - (seriesGap * growthSeries.length - 3)) / 2;
            return <g key={month.month}>
              {growthSeries.map((series, seriesIndex) => {
                const value = Number(month[series.key] || 0);
                const barHeight = value ? Math.max(2, (value / growthMaximum) * 145) : 0;
                return <rect key={series.key} x={groupX + seriesIndex * seriesGap} y={185 - barHeight} width={barWidth} height={barHeight} rx="2" fill={series.color}>
                  <title>{`${series.label}: ${value}`}</title>
                </rect>;
              })}
              <text x={20 + monthIndex * groupWidth + groupWidth / 2} y="207" textAnchor="middle">{new Date(`${month.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</text>
            </g>;
          })}
        </svg>
      </div> : <p className="quiet-empty">Growth data will appear as schools and members register.</p>}
    </Panel>}
    <Panel title={showAllSchools ? 'School directory' : 'Recent schools'} className="table-panel">
      {showAllSchools && <div className="toolbar"><label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, code, or location" /></label></div>}
      {actionNotice && <div className="notice-banner" role="status">{actionNotice}</div>}
      {loading && <p className="quiet-empty">Loading platform data…</p>}
      {error && <div className="notice-banner" role="alert">{error}<button className="text-link" onClick={() => setReloadKey((key) => key + 1)}>Retry</button></div>}
      {!loading && !error && !visibleSchools.length && <p className="quiet-empty">{query ? 'No schools match this search.' : 'No schools have been registered yet.'}</p>}
      {!loading && !error && visibleSchools.length > 0 && <div className="table-scroll"><table><thead><tr>{['School', 'Code', ...(showAllSchools ? ['Location', 'Subscription'] : []), 'Status', 'Staff', 'Students', 'Parents', 'Created', ...(showAllSchools ? ['Actions'] : [])].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{visibleSchools.map((school) => {
        const inactive = String(school.status || '').trim().toLowerCase() === 'inactive';
        const deleting = deletingSchoolId === school.id;
        const changing = changingSchoolId === school.id;
        const suspended = String(school.status || '').trim().toLowerCase() === 'suspended';
        return <tr key={school.id}>
          <td><span className="person-cell"><i className="table-avatar avatar-blue">{String(school.name || 'S').slice(0, 1)}</i><strong>{school.name || 'Unnamed school'}</strong></span><button className="text-link platform-school-open" type="button" onClick={() => setSelectedSchool(school)}>View school details</button></td>
          <td>{school.schoolCode || '-'}</td>
          {showAllSchools && <td>{[school.city, school.state, school.country].filter(Boolean).join(', ') || '-'}</td>}
          {showAllSchools && <td>{school.subscriptionStatus || 'None'}</td>}
          <td><span className={`status-tag ${String(school.status).toLowerCase() === 'active' ? 'status-active' : 'status-pending'}`}>{school.status || 'Unknown'}</span></td>
          <td>{Number(school.adminCount || 0) + Number(school.teacherCount || 0)}</td>
          <td>{Number(school.studentCount || 0).toLocaleString()}</td>
          <td>{Number(school.parentCount || 0).toLocaleString()}</td>
          <td>{school.createdAt ? new Date(school.createdAt).toLocaleDateString() : '-'}</td>
          {showAllSchools && <td>{changing ? 'Updating…' : <>
            {suspended
              ? <button className="text-link" type="button" disabled={Boolean(changingSchoolId)} onClick={() => handleChangeSchoolStatus(school, 'active')}>Reactivate</button>
              : <button className="text-link delete-link" type="button" disabled={Boolean(changingSchoolId)} onClick={() => handleChangeSchoolStatus(school, 'suspended')}>Suspend</button>}
            {inactive && <button className="text-link delete-link" type="button" disabled={Boolean(deletingSchoolId)} onClick={() => handleDeleteSchool(school)}><Trash2 size={14} />{deleting ? 'Deleting…' : 'Delete'}</button>}
          </>}</td>}
        </tr>;
      })}</tbody></table></div>}
    </Panel>
    {selectedSchool && <PlatformSchoolDetailsModal school={selectedSchool} onClose={() => setSelectedSchool(null)} />}
  </>;
}

function PlatformSchoolDetailsModal({ school, onClose }) {
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getPlatformSchoolDetails(school.id)
      .then((result) => { if (active) setDetails(result); })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load school details.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [school.id]);

  const schoolData = details?.school || school;
  const counts = details?.counts || {};
  const currency = schoolData.currency || 'NGN';
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal-card platform-school-modal" role="dialog" aria-modal="true" aria-labelledby="platform-school-title">
      <header className="modal-header">
        <div><span className="eyebrow">REGISTERED SCHOOL</span><h2 id="platform-school-title">{schoolData.name || 'School details'}</h2></div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close school details"><X size={19} /></button>
      </header>
      <div className="platform-school-content">
        {loading ? <p className="quiet-empty">Loading school profile, members, and transactions…</p> : error ? <div className="notice-banner" role="alert">{error}</div> : <>
          <div className="platform-school-profile">
            <div><small>School code</small><strong>{schoolData.schoolCode || '-'}</strong></div>
            <div><small>Contact email</small><strong>{schoolData.email || '-'}</strong></div>
            <div><small>Phone</small><strong>{schoolData.phone || '-'}</strong></div>
            <div><small>Location</small><strong>{[schoolData.address, schoolData.city, schoolData.state, schoolData.country].filter(Boolean).join(', ') || '-'}</strong></div>
            <div><small>Website</small><strong>{schoolData.website || '-'}</strong></div>
            <div><small>School type</small><strong>{schoolData.schoolType || '-'}</strong></div>
            <div><small>Registered</small><strong>{schoolData.createdAt ? new Date(schoolData.createdAt).toLocaleDateString() : '-'}</strong></div>
            {schoolData.motto && <div><small>Motto</small><strong>{schoolData.motto}</strong></div>}
          </div>
          <div className="platform-school-metrics">
            <MetricCard label="Staff" value={Number(counts.staff || 0).toLocaleString()} note={`${Number(counts.schoolAdmins || 0)} administrators · ${Number(counts.teachers || 0)} teachers`} icon={Users} tone="green" />
            <MetricCard label="Students" value={Number(counts.students || 0).toLocaleString()} note="Registered student accounts" icon={GraduationCap} tone="amber" />
            <MetricCard label="Parents" value={Number(counts.parents || 0).toLocaleString()} note="Registered parent accounts" icon={Users} tone="blue" />
            <MetricCard label="Platform charges" value={money(details.chargeTotal, currency)} note="Collected from recorded paid transactions" icon={Coins} tone="coral" />
          </div>
          <section className="platform-school-section">
            <h3>School member profiles <span>{details.members.length}</span></h3>
            {details.members.length ? <div className="table-scroll"><table><thead><tr>{['Name', 'Role', 'Email', 'Phone', 'Gender', 'Date of birth', 'Student / staff ID', 'Class', 'Address', 'Status'].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>
              {details.members.map((member) => <tr key={member.id}>
                <td><strong>{member.name || 'Unnamed user'}</strong></td><td>{member.role || '-'}</td><td>{member.email || '-'}</td><td>{member.phone || '-'}</td>
                <td>{member.gender || '-'}</td><td>{member.dateOfBirth || '-'}</td><td>{member.admissionNumber || member.staffId || '-'}</td><td>{member.className || '-'}</td><td>{member.address || '-'}</td><td>{member.status || '-'}</td>
              </tr>)}
            </tbody></table></div> : <p className="quiet-empty">No member profiles are registered for this school.</p>}
          </section>
          <section className="platform-school-section">
            <h3>Transactions and platform charges <span>{details.transactions.length}</span></h3>
            {details.transactions.length ? <div className="table-scroll"><table><thead><tr>{['Date', 'Type', 'Account', 'Reference', 'Status', 'Paid amount', 'Platform charge'].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>
              {details.transactions.map((transaction) => <tr key={transaction.id}>
                <td>{transaction.date ? new Date(transaction.date).toLocaleDateString() : '-'}</td><td>{transaction.category || '-'}</td><td>{transaction.accountName || '-'}</td><td>{transaction.reference || '-'}</td>
                <td><span className={`status-tag ${transaction.status === 'paid' ? 'status-active' : 'status-pending'}`}>{transaction.status || '-'}</span></td>
                <td>{money(transaction.amount, transaction.currency || currency)}</td><td>{money(transaction.chargeAmount, transaction.currency || currency)}</td>
              </tr>)}
            </tbody></table></div> : <p className="quiet-empty">No transactions have been recorded for this school.</p>}
          </section>
        </>}
      </div>
    </section>
  </div>;
}

function OpportunityHubPage({ user, opportunities, loading, error, onPublish, onDelete }) {
  const [audienceRoles, setAudienceRoles] = useState(['school_admin', 'staff', 'parent', 'student']);
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');
  const canPublish = user.role === 'super-admin';
  const audienceOptions = [
    { value: 'school_admin', label: 'School administrators' },
    { value: 'staff', label: 'Staff and teachers' },
    { value: 'parent', label: 'Parents and guardians' },
    { value: 'student', label: 'Students' },
  ];

  const toggleAudience = (role) => {
    setAudienceRoles((current) => current.includes(role)
      ? current.filter((value) => value !== role)
      : [...current, role]);
  };

  const submitOpportunity = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setFormError('');
    setFormNotice('');
    if (!audienceRoles.length) {
      setFormError('Choose at least one audience for this opportunity.');
      return;
    }

    setPublishing(true);
    try {
      await onPublish({
        title: formData.get('title'),
        description: formData.get('description'),
        applyUrl: formData.get('applyUrl'),
        audienceRoles,
        flyerFile: formData.get('flyer'),
      });
      form.reset();
      setAudienceRoles(['school_admin', 'staff', 'parent', 'student']);
      setFormNotice('Opportunity published. It is now available to the selected roles.');
    } catch (publishError) {
      setFormError(publishError instanceof Error ? publishError.message : 'Could not publish the opportunity.');
    } finally {
      setPublishing(false);
    }
  };

  const deleteOpportunity = async (opportunity) => {
    if (!window.confirm(`Delete "${opportunity.title}" from the Opportunity Hub? This cannot be undone.`)) return;
    setFormError('');
    setFormNotice('');
    setDeletingId(opportunity.id);
    try {
      const result = await onDelete(opportunity.id);
      setFormNotice(result.flyerCleanupError || `"${opportunity.title}" was deleted.`);
    } catch (deleteError) {
      setFormError(deleteError instanceof Error ? deleteError.message : 'Could not delete the opportunity.');
    } finally {
      setDeletingId('');
    }
  };

  const audienceLabel = (role) => audienceOptions.find((option) => option.value === role)?.label || role;
  return <>
    <PageHeading
      eyebrow="EDU-MEET OPPORTUNITY HUB"
      title="Opportunity Hub"
      description={`${opportunities.length} published ${opportunities.length === 1 ? 'opportunity' : 'opportunities'} available to you.`}
    />
    {canPublish && <Panel title="Publish an opportunity" className="table-panel">
      <form className="opportunity-publish-form" onSubmit={submitOpportunity}>
        <label>Opportunity title
          <input name="title" type="text" maxLength={150} required placeholder="e.g. National STEM Scholarship" />
        </label>
        <label>Details
          <textarea name="description" rows={4} maxLength={5000} required placeholder="Describe who can apply, eligibility, and key dates." />
        </label>
        <div className="opportunity-form-row">
          <label>Application link
            <input name="applyUrl" type="url" required placeholder="https://example.org/apply" />
          </label>
          <label>Flyer (JPEG, PNG, or WebP; up to 5 MB)
            <input name="flyer" type="file" accept="image/jpeg,image/png,image/webp" required />
          </label>
        </div>
        <fieldset className="opportunity-audiences">
          <legend>Who should see this opportunity?</legend>
          <div>{audienceOptions.map((option) => <label key={option.value}>
            <input type="checkbox" checked={audienceRoles.includes(option.value)} onChange={() => toggleAudience(option.value)} />
            <span>{option.label}</span>
          </label>)}</div>
        </fieldset>
        {formError && <div className="notice-banner" role="alert">{formError}</div>}
        {formNotice && <div className="notice-banner" role="status">{formNotice}</div>}
        <div className="opportunity-form-actions"><button className="button-primary" type="submit" disabled={publishing}>{publishing ? 'Publishing…' : 'Publish opportunity'}</button></div>
      </form>
    </Panel>}
    {error && <div className="notice-banner" role="alert">{error}</div>}
    {loading && !opportunities.length ? <p className="quiet-empty">Loading opportunities…</p>
      : opportunities.length ? <div className="opportunity-grid" aria-label="Published opportunities">
        {opportunities.map((opportunity) => <article className="opportunity-card" key={opportunity.id}>
          <div className="opportunity-flyer"><img src={opportunity.flyerUrl} alt={`${opportunity.title} flyer`} loading="lazy" /></div>
          <div className="opportunity-card-content">
            <div className="opportunity-card-meta"><span>Published</span><time dateTime={opportunity.publishedAt}>{opportunity.publishedAt ? new Date(opportunity.publishedAt).toLocaleDateString() : '-'}</time></div>
            <h2>{opportunity.title}</h2>
            <p>{opportunity.description}</p>
            {canPublish && <div className="opportunity-audience-tags">{(opportunity.audienceRoles || []).map((role) => <span key={role}>{audienceLabel(role)}</span>)}</div>}
            <a className="button-primary opportunity-apply-link" href={opportunity.applyUrl} target="_blank" rel="noopener noreferrer">Apply now<ArrowRight size={15} /></a>
            {canPublish && <button className="button-secondary" type="button" disabled={deletingId === opportunity.id} onClick={() => deleteOpportunity(opportunity)}><Trash2 size={14} />{deletingId === opportunity.id ? 'Deleting…' : 'Delete opportunity'}</button>}
          </div>
        </article>)}
      </div> : <EmptyState title="No opportunities yet" text={canPublish ? 'Publish an opportunity with a flyer and application link to share it with selected school roles.' : 'Published opportunities for your role will appear here.'} />}
  </>;
}

function PlatformUsersPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState('');

  const reload = async () => {
    setLoading(true);
    setError('');
    try {
      setUsers(await listPlatformUsers());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load platform users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { reload(); }, []);

  const updateUserStatus = async (account) => {
    const suspended = account.status === 'suspended';
    const reason = window.prompt(`Reason for ${suspended ? 'reactivating' : 'suspending'} ${account.name || account.email}?`) || '';
    setBusyId(account.id);
    setNotice('');
    setError('');
    try {
      await setPlatformUserStatus(account.id, suspended ? 'active' : 'suspended', reason);
      setNotice(`${account.name || account.email} was ${suspended ? 'reactivated' : 'suspended'}.`);
      await reload();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not update the user.');
    } finally {
      setBusyId('');
    }
  };

  const updateAdminRole = async (account) => {
    const action = account.isPlatformAdmin ? 'revoke' : 'grant';
    if (!window.confirm(`${action === 'grant' ? 'Grant' : 'Revoke'} platform administrator access for ${account.name || account.email}?`)) return;
    setBusyId(account.id);
    setNotice('');
    setError('');
    try {
      await setPlatformAdmin(account.id, action === 'grant');
      setNotice(`Platform administrator access was ${action === 'grant' ? 'granted to' : 'revoked from'} ${account.name || account.email}.`);
      await reload();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not update administrator access.');
    } finally {
      setBusyId('');
    }
  };

  const visibleUsers = users.filter((account) =>
    `${account.name || ''} ${account.email || ''} ${account.role || ''} ${account.schoolName || ''}`
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  );

  return <>
    <PageHeading eyebrow="PLATFORM ADMINISTRATION" title="Users" description="Search accounts, suspend access, and manage platform administrators." />
    <Panel title="Account directory" className="table-panel">
      <div className="toolbar"><label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search users, schools, or roles" /></label></div>
      {notice && <div className="notice-banner" role="status">{notice}</div>}
      {error && <div className="notice-banner" role="alert">{error}</div>}
      {loading ? <p className="quiet-empty">Loading platform users…</p> : visibleUsers.length === 0 ? <p className="quiet-empty">No users match this search.</p> : <div className="table-scroll"><table>
        <thead><tr>{['User', 'Role', 'School', 'Status', 'Created', 'Actions'].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{visibleUsers.map((account) => <tr key={account.id}>
          <td><span className="person-cell"><i className="table-avatar avatar-blue">{String(account.name || account.email || 'U').slice(0, 1).toUpperCase()}</i><span><strong>{account.name || 'Unnamed user'}</strong><small>{account.email || '-'}</small></span></span></td>
          <td>{account.isPlatformAdmin ? 'Super Admin' : account.role || '-'}</td>
          <td>{account.schoolName || '-'}</td>
          <td><span className={`status-tag ${account.status === 'active' ? 'status-active' : 'status-pending'}`}>{account.status || 'active'}</span></td>
          <td>{account.createdAt ? new Date(account.createdAt).toLocaleDateString() : '-'}</td>
          <td>
            <button className="text-link" type="button" disabled={busyId === account.id} onClick={() => updateUserStatus(account)}>
              {busyId === account.id ? 'Updating…' : account.status === 'suspended' ? 'Reactivate' : 'Suspend'}
            </button>
            <button className="text-link" type="button" disabled={busyId === account.id} onClick={() => updateAdminRole(account)}>
              {account.isPlatformAdmin ? 'Remove admin' : 'Make admin'}
            </button>
          </td>
        </tr>)}</tbody>
      </table></div>}
    </Panel>
  </>;
}

function PlatformAuditPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    listPlatformAuditLogs(250)
      .then((rows) => { if (active) setLogs(rows); })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load audit logs.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return <>
    <PageHeading eyebrow="SECURITY" title="Audit logs" description="Review privileged platform actions and configuration changes." />
    <Panel title="Recent activity" className="table-panel">
      {loading ? <p className="quiet-empty">Loading audit logs…</p> : error ? <div className="notice-banner" role="alert">{error}</div> : !logs.length ? <p className="quiet-empty">No privileged actions have been recorded yet.</p> : <div className="table-scroll"><table>
        <thead><tr>{['Time', 'Actor', 'Action', 'Target', 'Details'].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{logs.map((log, index) => <tr key={`${log.createdAt}-${index}`}>
          <td>{log.createdAt ? new Date(log.createdAt).toLocaleString() : '-'}</td>
          <td><strong>{log.actorName || 'System'}</strong><small>{log.actorEmail || ''}</small></td>
          <td>{log.action}</td>
          <td>{log.targetType ? `${log.targetType}: ${log.targetId || '-'}` : '-'}</td>
          <td>{log.metadata && Object.keys(log.metadata).length ? JSON.stringify(log.metadata) : '-'}</td>
        </tr>)}</tbody>
      </table></div>}
    </Panel>
  </>;
}

function PlatformSettingsPage() {
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    getPlatformSettings()
      .then((value) => { if (active) setSettings(value); })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load platform settings.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const saveSetting = async (key, value) => {
    setSaving(key);
    setNotice('');
    setError('');
    try {
      await updatePlatformSetting(key, value);
      setSettings((current) => ({ ...current, [key]: value }));
      setNotice('Platform setting updated.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update the setting.');
    } finally {
      setSaving('');
    }
  };

  const toggleSetting = (key) => {
    const current = settings[key]?.enabled === true;
    saveSetting(key, { enabled: !current });
  };

  return <>
    <PageHeading eyebrow="SYSTEM" title="Platform settings" description="Control global platform behavior and operational access." />
    {loading ? <p className="quiet-empty">Loading platform settings…</p> : <>
      {notice && <div className="notice-banner" role="status">{notice}</div>}
      {error && <div className="notice-banner" role="alert">{error}</div>}
      <div className="dashboard-grid">
        {[
          ['maintenance_mode', 'Maintenance mode', 'Prevent normal access while platform maintenance is performed.'],
          ['registration_enabled', 'School registration', 'Allow new schools to create accounts.'],
          ['require_mfa', 'Require MFA', 'Require multi-factor authentication for privileged accounts.'],
        ].map(([key, title, description]) => <Panel key={key} title={title} className="table-panel">
          <p>{description}</p>
          <button className="primary-button" type="button" disabled={saving === key} onClick={() => toggleSetting(key)}>
            {saving === key ? 'Saving…' : settings[key]?.enabled ? 'Disable' : 'Enable'}
          </button>
        </Panel>)}
        <Panel title="Support message" className="table-panel">
          <label>Message<input value={settings.support_message?.text || ''} onChange={(event) => setSettings((current) => ({ ...current, support_message: { text: event.target.value } }))} /></label>
          <button className="primary-button" type="button" disabled={saving === 'support_message'} onClick={() => saveSetting('support_message', settings.support_message || { text: '' })}>
            {saving === 'support_message' ? 'Saving…' : 'Save message'}
          </button>
        </Panel>
      </div>
    </>}
  </>;
}

function HomePage({ user, workspace, onNavigate, onAdd, onStudentIdCard, onParentIdCard, onViewPaymentReceipt, idCardAccessGranted, idCardPrice, idCardGrants, accessBusy }) {
  const { students, staff, classes, attendance, payments, announcements, events } = workspace;
  const classTeacherProfile = user.role === 'teacher'
    ? staff.find((item) => item.authUid === user.uid || item.email === user.email)
    : null;
  const canPlanTimetable = user.role === 'admin'
    || (classTeacherProfile?.teacherType === 'class' && Boolean(classTeacherProfile.classIds?.length));
  const todayAttendance = attendance.filter((item) => item.date === todayKey() && item.kind !== 'staff' && item.kind !== 'classroom');
  const present = todayAttendance.filter((item) => ['Present', 'Late'].includes(item.status)).length;
  const collection = payments.filter((item) => item.date?.startsWith(todayKey().slice(0, 7))).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const isStudent = user.role === 'student';
  const greetingName = user.name?.split(' ')[0] || 'there';
  return <>
    <PageHeading eyebrow="SCHOOL OVERVIEW" title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${greetingName}`} description={`${workspace.profile.term || 'First term'}  ·  ${workspace.profile.session || '2026/2027'} session`} actions={<span className="live-pill"><i /> SCHOOL WORKSPACE</span>} />
    {isStudent ? <StudentOverview user={user} workspace={workspace} onNavigate={onNavigate} onStudentIdCard={onStudentIdCard} idCardAccessGranted={idCardAccessGranted} idCardPrice={idCardPrice} accessBusy={accessBusy} /> : user.role === 'parent' ? <ParentOverview user={user} workspace={workspace} onNavigate={onNavigate} onParentIdCard={onParentIdCard} onViewReceipt={onViewPaymentReceipt} idCardPrice={idCardPrice} idCardGrants={idCardGrants} accessBusy={accessBusy} /> : <>
      <div className="metric-grid"><MetricCard label="Total students" value={students.length.toLocaleString()} note="Enrolled this session" icon={GraduationCap} tone="green" />{user.role !== 'teacher' && <MetricCard label="Active staff" value={staff.filter((item) => item.status !== 'Inactive').length.toLocaleString()} note={`${staff.filter((item) => item.role === 'teacher').length} teachers`} icon={Users} tone="blue" />}<MetricCard label="Present today" value={todayAttendance.length ? `${present} / ${todayAttendance.length}` : '"'} note={todayAttendance.length ? `${todayAttendance.filter((item) => item.status === 'Absent').length} absent` : 'Attendance not recorded yet'} icon={ClipboardCheck} tone="amber" />{user.role !== 'teacher' && <MetricCard label="Fees collected" value={money(collection, workspace.profile.currency)} note="This month" icon={Coins} tone="coral" />}</div>
      <div className="dashboard-grid"><Panel title="School activity" className="activity-panel"><div className="activity-summary"><div><span className="chart-kicker">STUDENT ATTENDANCE</span><strong>{todayAttendance.length ? `${Math.round((present / todayAttendance.length) * 100)}%` : '"'}</strong><small>{todayAttendance.length ? `${present} students present today` : "Mark today's attendance to see a summary"}</small></div><div className="donut" style={{ '--percent': todayAttendance.length ? `${(present / todayAttendance.length) * 100}%` : '0%' }}><span>{todayAttendance.length ? `${Math.round((present / todayAttendance.length) * 100)}%` : '0%'}</span></div></div><div className="chart-baseline"><span>Attendance updates appear here as your school records them.</span></div></Panel>{(user.role === 'admin' || canPlanTimetable) && <Panel title="Quick actions" className="quick-panel"><div className="quick-actions">{user.role === 'admin' && <><button onClick={() => onAdd('student')}><span className="quick-icon green"><Users size={18} /></span><span><strong>Add a student</strong><small>Register a learner</small></span><ArrowRight size={15} /></button><button onClick={() => onAdd('announcement')}><span className="quick-icon amber"><Bell size={18} /></span><span><strong>Share an update</strong><small>Post a school announcement</small></span><ArrowRight size={15} /></button></>}{canPlanTimetable && <button onClick={() => onAdd('period')}><span className="quick-icon blue"><CalendarDays size={18} /></span><span><strong>Plan extra-curricular subject or activity</strong><small>Schedule class subjects and school activities</small></span><ArrowRight size={15} /></button>}</div></Panel>}<Panel title="Recent announcements" link="View all" onClick={() => onNavigate('updates')} className="announcements-panel">{announcements.length ? <div className="announcement-list">{announcements.slice(0, 4).map((item) => <AnnouncementRow key={item.id} item={item} workspace={workspace} />)}</div> : <div className="compact-empty"><Bell size={19} /><span><strong>No announcements yet</strong><small>School updates will appear here.</small></span><button onClick={() => onAdd('announcement')} aria-label="Create announcement"><Plus size={17} /></button></div>}</Panel><Panel title="Upcoming events" link="View calendar" onClick={() => onNavigate('calendar')} className="events-panel">{events.filter((item) => item.date >= todayKey()).length ? events.filter((item) => item.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3).map((event) => <div className="event-row" key={event.id}><span className="event-date"><strong>{new Date(`${event.date}T00:00:00`).getDate()}</strong><small>{new Date(`${event.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</small></span><span><strong>{event.title}</strong><small>{event.type || 'School event'}</small></span></div>) : <div className="compact-empty"><CalendarDays size={19} /><span><strong>No upcoming events</strong><small>Add school events and deadlines.</small></span><button onClick={() => onAdd('event')} aria-label="Add event"><Plus size={17} /></button></div>}</Panel></div>
      {user.role === 'super-admin' && <div className="super-admin-note"><Shield size={16} /><span><strong>Account access</strong> Assign school account roles from the access panel below.</span></div>}
    </>}
  </>;
}
function StudentOverview({ user, workspace, onNavigate, onStudentIdCard, idCardAccessGranted, idCardPrice, accessBusy }) {
  const student = workspace.students.find((item) => item.admissionNumber === user.admissionNumber) || user;
  const studentClass = workspace.classes.find((item) => classLabel(item).toLowerCase() === String(student.className || '').toLowerCase());
  const periods = workspace.classTimetable.filter((item) => item.classId === studentClass?.id).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const assessments = workspace.scheduledAssessments.filter((item) => item.classId === studentClass?.id && item.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date));
  return <><div className="student-welcome"><div><span className="eyebrow">STUDENT WORKSPACE</span><h2>Hello, {user.name}</h2><p>{student.className || 'Class not assigned'}</p></div><span className="welcome-mark"><GraduationCap size={26} /></span></div>
    <Panel title="My AI Companion" className="student-ai-card"><p>This feature is temporarily locked.</p><button className="button-secondary" type="button" disabled><Shield size={15} />Temporarily unavailable</button></Panel>
    <Panel title="Student ID card" className="student-access-panel"><p>{idCardAccessGranted ? 'Your parent has paid. You can view and print your card.' : 'Payment is required to view or print your ID card.'}</p><button className="button-primary" type="button" disabled={accessBusy || !idCardAccessGranted} onClick={onStudentIdCard}>{idCardAccessGranted ? 'View and print ID card' : 'Parent payment required'}</button></Panel>
    <div className="student-grid"><Panel title="Class timetable" link="Open timetable" onClick={() => onNavigate('schedule')} className="student-panel"><SimplePeriods periods={periods.slice(0, 5)} empty="No timetable periods are scheduled for your class yet." /></Panel><Panel title="Upcoming tests & examinations" link="View schedule" onClick={() => onNavigate('schedule')} className="student-panel"><div className="announcement-list">{assessments.length ? assessments.slice(0, 4).map((item) => <div className="list-row" key={item.id}><span className="list-icon blue"><CalendarDays size={16} /></span><span className="list-main"><strong>{item.kind}: {item.title}</strong><small>{item.subject}  ·  {formattedDate(item.date)}</small></span><span className="status-tag status-info">Upcoming</span></div>) : <p className="quiet-empty">No upcoming tests or examinations are scheduled.</p>}</div></Panel></div><Panel title="School updates" link="All updates" onClick={() => onNavigate('updates')}><div className="announcement-list">{workspace.announcements.length ? workspace.announcements.slice(0, 3).map((item) => <AnnouncementRow key={item.id} item={item} workspace={workspace} />) : <p className="quiet-empty">School announcements will appear here.</p>}</div></Panel></>;
}
function AICompanionPage({ user, workspace }) {
  const student = workspace.students.find((item) => item.authUid === user.uid
    || String(item.admissionNumber || '').toUpperCase() === String(user.admissionNumber || '').toUpperCase()) || user;
  const studentClass = String(student.className || user.className || '');
  const subjects = Array.isArray(student.subjects) ? student.subjects : [];
  const [conversations, setConversations] = useState([]);
  const [selectedConversationId, setSelectedConversationId] = useState('');
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      setLoadingHistory(true);
      setError('');
      try {
        const result = await invokeAiCompanion({ action: 'list_conversations' });
        if (!Array.isArray(result.conversations)) throw new Error('The AI Companion returned an invalid learning history.');
        if (!active) return;
        setConversations(result.conversations);
        const firstConversation = result.conversations[0];
        if (firstConversation) {
          setSelectedConversationId(firstConversation.id);
          setLoadingMessages(true);
          const messageResult = await invokeAiCompanion({
            action: 'load_conversation',
            conversationId: firstConversation.id,
          });
          if (!Array.isArray(messageResult.messages)) throw new Error('The AI Companion returned an invalid conversation.');
          if (active) setMessages(messageResult.messages);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load your AI learning history.');
      } finally {
        if (active) {
          setLoadingHistory(false);
          setLoadingMessages(false);
        }
      }
    };
    loadHistory();
    return () => { active = false; };
  }, [user.uid]);
  useEffect(() => {
    if (!selectedFlyer) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setSelectedFlyer(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedFlyer]);

  const createConversation = async () => {
    const result = await invokeAiCompanion({ action: 'create_conversation' });
    if (!result.conversation?.id) throw new Error('The AI Companion could not create a conversation.');
    const conversation = result.conversation;
    setConversations((current) => [conversation, ...current]);
    setSelectedConversationId(conversation.id);
    setMessages([]);
    setError('');
    return conversation;
  };

  const openConversation = async (conversationId) => {
    if (conversationId === selectedConversationId) return;
    setSelectedConversationId(conversationId);
    setMessages([]);
    setError('');
    setLoadingMessages(true);
    try {
      const result = await invokeAiCompanion({ action: 'load_conversation', conversationId });
      if (!Array.isArray(result.messages)) throw new Error('The AI Companion returned an invalid conversation.');
      setMessages(result.messages);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this conversation.');
    } finally {
      setLoadingMessages(false);
    }
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    const message = draft.trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    try {
      let conversationId = selectedConversationId;
      if (!conversationId) conversationId = (await createConversation()).id;
      const result = await invokeAiCompanion({ action: 'send_message', conversationId, message });
      if (!Array.isArray(result.messages) || result.messages.length !== 2) {
        throw new Error('The AI Companion returned an incomplete tutor response.');
      }
      const savedMessages = [...result.messages].sort((first, second) => String(first.created_at).localeCompare(String(second.created_at)));
      setMessages((current) => [...current, ...savedMessages]);
      setDraft('');
      setConversations((current) => current.map((conversation) => conversation.id === conversationId
        ? { ...conversation, title: result.title || conversation.title, updated_at: new Date().toISOString() }
        : conversation).sort((first, second) => String(second.updated_at).localeCompare(String(first.updated_at))));
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send your question to the AI Companion.');
    } finally {
      setSending(false);
    }
  };

  const suggestions = subjects.length
    ? [`Explain a ${subjects[0]} topic step by step`, 'Give me a practice question', 'Help me understand a difficult idea']
    : ['Explain a topic step by step', 'Give me a practice question', 'Help me understand a difficult idea'];
  return <>
    <PageHeading
      eyebrow="STUDENT LEARNING"
      title="My AI Companion"
      description="Ask questions, learn step by step, and keep your study conversations together."
      actions={<span className="ai-model-badge"><Sparkles size={14} />EduMeet AI Tutor</span>}
    />
    <div className="ai-companion-layout">
      <aside className="ai-history-panel" aria-label="AI learning history">
        <div className="ai-history-heading">
          <div><strong>Learning history</strong><small>Private to your account</small></div>
          <button className="button-secondary" type="button" disabled={sending || loadingHistory || loadingMessages} onClick={() => createConversation().catch((createError) => setError(createError instanceof Error ? createError.message : 'Could not start a conversation.'))}><Plus size={14} />New</button>
        </div>
        {loadingHistory
          ? <p className="ai-history-empty" role="status">Loading your learning history…</p>
          : conversations.length
            ? <div className="ai-conversation-list">{conversations.map((conversation) => <button
              key={conversation.id}
              className={`ai-conversation-item ${selectedConversationId === conversation.id ? 'selected' : ''}`}
              type="button"
              disabled={sending || loadingMessages}
              aria-current={selectedConversationId === conversation.id ? 'page' : undefined}
              onClick={() => openConversation(conversation.id)}
            ><MessageCircle size={15} /><span><strong>{conversation.title}</strong><small>{new Date(conversation.updated_at).toLocaleDateString()}</small></span></button>)}</div>
            : <p className="ai-history-empty">Your learning conversations will appear here.</p>}
      </aside>
      <section className="ai-tutor-panel" aria-label="AI tutor conversation">
        <header className="ai-tutor-heading">
          <span className="ai-tutor-icon"><Sparkles size={19} /></span>
          <span><strong>AI Tutor</strong><small>{studentClass || 'Class level not available'}{subjects.length ? ` · ${subjects.slice(0, 3).join(', ')}` : ''}</small></span>
          <span className="ai-generated-badge">AI-generated support</span>
        </header>
        <div className="ai-privacy-note"><CircleHelp size={15} /><span>Don't share passwords, contact details, or other private information. Your tutor is a learning aid-not a replacement for your teacher.</span></div>
        <div className="ai-message-list" role="log" aria-live="polite" aria-relevant="additions">
          {loadingMessages && <p className="ai-history-empty" role="status">Opening conversation…</p>}
          {!loadingMessages && !messages.length && <div className="ai-welcome-message">
            <span className="ai-tutor-icon"><Sparkles size={20} /></span>
            <h2>What would you like to learn today?</h2>
            <p>I'll explain ideas in manageable steps and help you practise.</p>
            <div className="ai-suggestions">{suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => setDraft(suggestion)}>{suggestion}</button>)}</div>
          </div>}
          {messages.map((message) => <article className={`ai-message ai-message-${message.role}`} key={message.id}>
            <span className="ai-message-label">{message.role === 'assistant' ? 'AI Tutor' : 'You'}</span>
            <p>{message.content}</p>
          </article>)}
          {sending && <p className="ai-typing-indicator" role="status"><Sparkles size={14} />EduMeet AI Tutor is preparing an explanation…</p>}
        </div>
        {error && <div className="form-alert ai-error" role="alert">{error}</div>}
        <form className="ai-composer" onSubmit={sendMessage}>
          <label htmlFor="ai-companion-question">Your question</label>
          <div className="ai-composer-row">
            <textarea
              id="ai-companion-question"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask about a subject or topic…"
              rows={3}
              maxLength={2000}
              disabled={sending}
            />
            <button className="button-primary" type="submit" disabled={sending || !draft.trim()} aria-label="Send question">
              <Send size={16} />{sending ? 'Thinking…' : 'Send'}
            </button>
          </div>
          <small>{draft.length}/2000 characters · Keep personal details out of your question.</small>
        </form>
      </section>
    </div>
  </>;
}
function ParentOverview({ user, workspace, onNavigate, onParentIdCard, onViewReceipt, idCardPrice, idCardGrants = [], accessBusy }) {
  const children = workspace.students;
  const childAdmissions = new Set(children.map((student) => String(student.admissionNumber || '').trim().toUpperCase()));
  const receipts = workspace.payments
    .filter((payment) => payment.receiptNumber && (
      String(payment.parentAuthUid || '') === String(user.uid || '')
      || childAdmissions.has(String(payment.studentAdmissionNumber || '').trim().toUpperCase())
    ))
    .slice()
    .sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')));
  const childClassIds = new Set(workspace.classes.filter((schoolClass) => children.some((student) => classLabel(schoolClass).toLowerCase() === String(student.className || '').toLowerCase())).map((schoolClass) => schoolClass.id));
  const assessments = workspace.scheduledAssessments.filter((item) => childClassIds.has(item.classId) && item.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date));
  const childAuthIds = new Set(children.map((student) => student.authUid).filter(Boolean));
  const cbtResults = workspace.cbtAttempts.filter((attempt) => childAuthIds.has(attempt.student_id));
  const updates = workspace.announcements.filter((item) => ['Whole school', 'Parents', 'parent'].includes(item.audience));
  return <>
    <div className="student-welcome"><div><span className="eyebrow">FAMILY & SCHOOL UPDATES</span><h2>Welcome, {user.name}</h2><p>{children.length ? `${children.length} linked ${children.length === 1 ? 'child' : 'children'}` : 'Your family and school updates workspace'}</p></div><span className="welcome-mark"><Users size={24} /></span></div>
    {children.length ? <div className="metric-grid compact-metrics">{children.map((student) => <article className="metric-card" key={student.id}><span className="metric-icon green"><GraduationCap size={18} /></span><span className="metric-label">Linked student</span><strong>{student.name}</strong><small>{student.className || 'Class not assigned'}</small><small>{workspace.attendance.filter((item) => item.studentId === student.id && item.kind !== 'classroom' && item.kind !== 'staff' && item.date.startsWith(todayKey().slice(0, 7))).length} attendance records this month</small></article>)}</div> : <div className="notice-banner"><CircleHelp size={16} />No student is linked to this parent account yet. Ask your school administrator to update the parent profile.</div>}
    {children.length > 0 && <Panel title="Children's ID cards" className="student-access-panel"><div className="result-save-actions">{children.map((student) => {
      const granted = idCardGrants.some((grant) => grant.feature === 'id_card'
        && String(grant.student_admission_number || '').toUpperCase() === String(student.admissionNumber || '').toUpperCase());
      return <button key={student.id} className="button-primary" type="button" disabled={accessBusy} onClick={() => onParentIdCard(student)}>{accessBusy ? 'Opening Paystack…' : granted ? `View ID card · ${student.name}` : `Pay ${money(500 + idCardPrice, 'NGN')} · ${student.name}`}</button>;
    })}</div></Panel>}
    <Panel title="Payment receipts" className="parent-receipts-panel">
      {receipts.length
        ? <div className="parent-receipt-list">{receipts.slice(0, 8).map((payment) => <article className="parent-receipt-row" key={payment.id}>
          <span className="list-icon green"><Coins size={16} /></span>
          <span className="list-main"><strong>{payment.category}</strong><small>{payment.studentName || payment.parentName || 'Parent account'} · {payment.receiptNumber} · {formattedDate(payment.date)}</small></span>
          <strong className="parent-receipt-amount">{money(payment.amount, payment.currency || workspace.profile.currency)}</strong>
          <button className="text-link" type="button" onClick={() => onViewReceipt(payment)}>View receipt</button>
        </article>)}</div>
        : <p className="quiet-empty">Receipts for payments recorded for your linked children will appear here.</p>}
    </Panel>
    <div className="student-grid">
      <Panel title="School updates" link="All updates" onClick={() => onNavigate('updates')}><div className="announcement-list">{updates.length ? updates.slice(0, 4).map((item) => <AnnouncementRow key={item.id} item={item} workspace={workspace} />) : <p className="quiet-empty">School announcements will appear here.</p>}</div></Panel>
      <Panel title="Upcoming tests & examinations" link="View schedule" onClick={() => onNavigate('schedule')}><div className="announcement-list">{assessments.length ? assessments.slice(0, 4).map((item) => <div className="list-row" key={item.id}><span className="list-icon blue"><CalendarDays size={16} /></span><span className="list-main"><strong>{item.kind}: {item.title}</strong><small>{item.subject}  ·  {formattedDate(item.date)}</small></span></div>) : <p className="quiet-empty">No upcoming tests or examinations are scheduled.</p>}</div></Panel>
      <Panel title="Children's results" link="View report cards" onClick={() => onNavigate('results')}><p className="quiet-empty">View published report cards for your linked children.</p></Panel>
    </div>
    {cbtResults.length > 0 && <Panel title="Children's CBT results" className="table-panel"><PeopleTable headings={['Student', 'Exam', 'Score', 'Submitted']} rows={cbtResults.map((attempt) => [attempt.student_name, workspace.cbtExams.find((exam) => exam.id === attempt.exam_id)?.title || 'CBT exam', `${attempt.score}/${attempt.total_questions}`, new Date(attempt.submitted_at).toLocaleString()])} /></Panel>}
  </>;
}

function ParentSchoolInvoices({ user, workspace, onViewReceipt, refreshToken }) {
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyInvoiceId, setBusyInvoiceId] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [liveNotice, setLiveNotice] = useState('');

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    let refreshQueued = false;
    const refresh = (showLoading = false) => {
      if (requestInFlight) {
        refreshQueued = true;
        return;
      }
      requestInFlight = true;
      if (showLoading) setLoading(true);
      listSchoolFeeInvoices()
        .then((items) => {
          if (active) {
            setInvoices(items.filter((invoice) => String(invoice.parentId) === String(user.uid)));
            setError('');
          }
        })
        .catch((loadError) => {
          if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load school fee invoices.');
        })
        .finally(() => {
          requestInFlight = false;
          if (active && showLoading) setLoading(false);
          if (active && refreshQueued) {
            refreshQueued = false;
            window.setTimeout(() => refresh(), 0);
          }
        });
    };
    const refreshFromFocus = () => refresh();
    let unsubscribe = () => {};
    try {
      unsubscribe = subscribeToSchoolFinanceUpdates({
        schoolId: user.schoolId,
        parentId: user.uid,
        onChange: refreshFromFocus,
        onStatus: (status) => {
          if (status === 'SUBSCRIBED') setLiveNotice('');
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            setLiveNotice('Live invoice updates are temporarily unavailable; automatic refresh is active.');
          }
        },
      });
    } catch {
      setLiveNotice('Live invoice updates are unavailable; automatic refresh is active.');
    }
    refresh(true);
    const interval = window.setInterval(refreshFromFocus, 30000);
    window.addEventListener('focus', refreshFromFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshFromFocus);
      unsubscribe();
    };
  }, [user.uid, user.schoolId, refreshToken]);

  const payInvoice = async (event, invoice) => {
    event.preventDefault();
    setPaymentError('');
    const amount = Number(new FormData(event.currentTarget).get('amount'));
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number(invoice.balance)) {
      setPaymentError(`Enter an amount greater than zero and no more than the ${money(invoice.balance, 'NGN')} balance.`);
      return;
    }
    setBusyInvoiceId(invoice.id);
    try {
      const payment = await initializeSchoolFeeInvoicePayment(invoice.id, amount);
      if (payment.paid) {
        setInvoices(await listSchoolFeeInvoices());
        setPaymentError('This invoice payment is already confirmed.');
        return;
      }
      if (!payment.authorizationUrl) throw new Error('Paystack did not return a checkout link.');
      window.location.assign(payment.authorizationUrl);
    } catch (paymentStartError) {
      setPaymentError(paymentStartError instanceof Error ? paymentStartError.message : 'Could not start the invoice payment.');
    } finally {
      setBusyInvoiceId('');
    }
  };

  return <Panel title="School fee invoices" className="parent-invoices-panel">
    {error && <p className="form-alert" role="alert">{error}</p>}
    {paymentError && <p className="form-alert" role="alert">{paymentError}</p>}
    {liveNotice && <p className="quiet-empty" role="status">{liveNotice}</p>}
    {loading
      ? <p className="quiet-empty">Loading invoices…</p>
      : invoices.length ? <div className="parent-invoice-list">{invoices.map((invoice) => (
        <article className="parent-invoice-card" key={invoice.id}>
          <header className="parent-invoice-header">
            <div><strong>{invoice.invoiceNumber}</strong><small>{invoice.term} · {invoice.session}</small></div>
            <span className={`status-tag ${invoice.status === 'paid' ? 'status-active' : invoice.status === 'partial' ? 'status-info' : 'status-warning'}`}>{invoice.status}</span>
          </header>
          <div className="parent-invoice-items">{invoice.items.map((item) => (
            <div className="parent-invoice-item" key={item.id}>
              <span><strong>{item.feeName}</strong><small>{item.studentName} · {item.className}</small></span>
              <strong>{money(item.amount, invoice.currency)}</strong>
            </div>
          ))}</div>
          <div className="parent-invoice-totals">
            <span>Invoice total <strong>{money(invoice.totalAmount, invoice.currency)}</strong></span>
            <span>Paid <strong>{money(invoice.paidAmount, invoice.currency)}</strong></span>
            <span>Remaining balance <strong>{money(invoice.balance, invoice.currency)}</strong></span>
          </div>
          {invoice.payments.length > 0 && <div className="parent-invoice-payments">
            {invoice.payments.map((payment) => <div className="parent-invoice-payment" key={payment.id}>
              <span>{payment.receiptNumber} · {formattedDate(payment.date)}</span>
              <strong>{money(payment.amount, payment.currency)}</strong>
              <button className="text-link" type="button" onClick={() => onViewReceipt(payment)}>View receipt</button>
            </div>)}
          </div>}
          {invoice.pendingPayment?.checkoutUrl
            ? <a className="button-primary parent-invoice-checkout" href={invoice.pendingPayment.checkoutUrl}>Continue pending payment · {money(invoice.pendingPayment.grossAmount, invoice.currency)}</a>
            : Number(invoice.balance) > 0 && <form className="parent-invoice-pay-form" onSubmit={(event) => payInvoice(event, invoice)}>
              <label>Amount to pay<input name="amount" type="number" min="0.01" max={invoice.balance} step="0.01" defaultValue={invoice.balance} required /></label>
              <button className="button-primary" type="submit" disabled={busyInvoiceId === invoice.id}>{busyInvoiceId === invoice.id ? 'Opening Paystack…' : 'Pay online'}</button>
              <small>A ₦50 Edu-Meet fee is added to each online payment. Offline payments recorded by the school do not include this fee.</small>
            </form>}
        </article>
      ))}</div>
      : <p className="quiet-empty">Invoices from your school will appear here.</p>}
  </Panel>;
}

function StudentAssignmentPicker({ students, selectedAdmissions, onChange, label, emptyMessage }) {
  const [search, setSearch] = useState('');
  const selected = new Set(selectedAdmissions.map((admission) => String(admission).trim().toUpperCase()).filter(Boolean));
  const selectedStudents = students.filter((student) => selected.has(String(student.admissionNumber || '').trim().toUpperCase()));
  const normalizedSearch = search.trim().toLowerCase();
  const matches = normalizedSearch
    ? students.filter((student) => `${student.name || ''} ${student.className || ''}`.toLowerCase().includes(normalizedSearch)
      && !selected.has(String(student.admissionNumber || '').trim().toUpperCase())).slice(0, 30)
    : [];
  const toggleStudent = (student, checked) => {
    const admission = String(student.admissionNumber || '').trim().toUpperCase();
    if (!admission) return;
    onChange((current) => checked
      ? [...new Set([...current, admission])]
      : current.filter((value) => String(value).trim().toUpperCase() !== admission));
  };
  const renderStudentOption = (student) => {
    const admission = String(student.admissionNumber || '').trim().toUpperCase();
    return <label key={student.id || admission} className="student-assignment-option">
      <input type="checkbox" checked={selected.has(admission)} onChange={(event) => toggleStudent(student, event.target.checked)} />
      <span>{student.name} · {student.className || 'Class not assigned'}</span>
    </label>;
  };

  return <fieldset className="class-checkbox-field student-assignment-picker">
    <legend>{label}</legend>
    <label className="search-box student-assignment-search"><Search size={16} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search students by name or class" /></label>
    {selectedStudents.length > 0 && <div className="student-assignment-selected"><strong>Selected ({selectedStudents.length})</strong>{selectedStudents.map(renderStudentOption)}</div>}
    {normalizedSearch
      ? matches.length
        ? <div className="student-assignment-results">{matches.map(renderStudentOption)}</div>
        : <small>No unselected students match this search.</small>
      : students.length
        ? <small>Enter a student name or class to search and select children.</small>
        : <small>{emptyMessage}</small>}
    {students.length > 0 && !students.some((student) => String(student.admissionNumber || '').trim()) && <small>Student records are missing admission numbers and cannot be linked.</small>}
  </fieldset>;
}
function MemberProfileDialog({ profile, role, workspace, user, onClose, onSave }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(profile.avatarUrl || '');
  const [avatarDataUri, setAvatarDataUri] = useState(profile.avatarUrl || '');
  const [teacherType, setTeacherType] = useState(profile.teacherType || 'class');
  const [linkedStudentAdmissionNumbers, setLinkedStudentAdmissionNumbers] = useState(() => (
    (profile.studentAdmissionNumbers || [profile.studentAdmissionNumber]).filter(Boolean).map((admission) => String(admission).toUpperCase())
  ));
  const allSubjects = [...new Set([
    ...COMMON_SUBJECTS,
    ...workspace.classTimetable.map((item) => item.subject),
    ...workspace.scheduledAssessments.map((item) => item.subject),
    ...(profile.subjects || []),
    profile.subject,
  ].map((subject) => String(subject || '').trim()).filter(Boolean))].sort();
  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const form = new FormData(event.currentTarget);
      const selectedAdmissions = role === 'parent' ? linkedStudentAdmissionNumbers : [];
      const classIds = role === 'teacher' ? form.getAll('classIds').map(String) : [];
      const subjects = role === 'teacher' ? form.getAll('subjects').map(String) : [];
      if (role === 'parent' && !selectedAdmissions.length) throw new Error('Assign at least one child to this parent.');
      if (role === 'teacher' && !classIds.length) throw new Error('Assign the teacher to at least one class.');
      if (role === 'teacher' && teacherType === 'subject' && !subjects.length) throw new Error('Choose at least one subject for this subject teacher.');
      await onSave({
        name: String(form.get('name') || '').trim(),
        phone: String(form.get('phone') || '').trim(),
        teacherType: role === 'teacher' ? teacherType : '',
        classIds,
        subjects: role === 'teacher' ? subjects : role === 'student' ? form.getAll('subjects').map(String) : [],
        gender: role === 'student' ? String(form.get('gender') || '') : '',
        dateOfBirth: role === 'student' ? String(form.get('dateOfBirth') || '') : '',
        stateOfOrigin: role === 'student' ? String(form.get('stateOfOrigin') || '') : '',
        className: role === 'student' ? String(form.get('className') || '') : '',
        parentName: role === 'student' ? String(form.get('parentName') || '').trim() : '',
        parentPhone: role === 'student' ? String(form.get('parentPhone') || '').trim() : '',
        linkedStudentAdmissionNumbers: selectedAdmissions,
        avatarUrl: avatarDataUri,
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update this profile.');
    } finally {
      setSaving(false);
    }
  };
  const selectPhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError(file.size > 5 * 1024 * 1024 ? 'Choose a photo smaller than 5 MB.' : 'Choose a JPEG, PNG, or WebP photo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAvatarPreview(String(reader.result || ''));
      setAvatarDataUri(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal-card" role="dialog" aria-modal="true"><header className="modal-header"><div><span className="eyebrow">MEMBER PROFILE</span><h2>{role === 'student' ? 'Student profile' : role === 'teacher' ? 'Teacher profile' : 'Parent / guardian profile'}</h2></div><button className="icon-button" type="button" onClick={onClose}><X size={19} /></button></header><form className="modal-form" onSubmit={submit}><div className="modal-fields">
    {role === 'student' && <label>Profile photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPhoto} /></label>}
    {role === 'student' && avatarPreview && <img className="member-profile-preview" src={avatarPreview} alt={profile.name} />}
    <label>Full name<input name="name" defaultValue={profile.name || ''} required /></label>
    {role === 'student' ? <>
      <label>Gender<select name="gender" defaultValue={profile.gender || ''} required><option value="" disabled>Select gender</option><option>Male</option><option>Female</option></select></label>
      <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={profile.dateOfBirth || ''} required /></label>
      <label>State of origin<input name="stateOfOrigin" defaultValue={profile.stateOfOrigin || ''} required /></label>
      <label>Class<select name="className" defaultValue={profile.className || ''} required><option value="" disabled>Select class</option>{workspace.classes.map((item) => <option key={item.id} value={classLabel(item)}>{classLabel(item)}</option>)}</select></label>
      <fieldset className="class-checkbox-field"><legend>Subjects the student will do</legend>{allSubjects.map((subject) => <label key={subject}><input type="checkbox" name="subjects" value={subject} defaultChecked={(profile.subjects || []).includes(subject)} />{subject}</label>)}</fieldset>
      <label>Parent / guardian name<input name="parentName" defaultValue={profile.parentName || ''} required /></label>
      <label>Parent phone number<input name="parentPhone" defaultValue={profile.parentPhone || ''} required /></label>
    </> : role === 'parent' ? <>
      <label>Email address<input value={profile.email || ''} readOnly /></label>
      <label>Phone number<input name="phone" defaultValue={profile.phone || ''} required /></label>
      <StudentAssignmentPicker
        students={workspace.students}
        selectedAdmissions={linkedStudentAdmissionNumbers}
        onChange={setLinkedStudentAdmissionNumbers}
        label="Assigned children"
        emptyMessage="Add students before linking this parent account."
      />
    </> : <>
      <label>Email address<input value={profile.email || ''} readOnly /></label>
      <label>Phone number<input name="phone" defaultValue={profile.phone || ''} /></label>
      <label>Teacher type<select name="teacherType" value={teacherType} onChange={(event) => setTeacherType(event.target.value)}><option value="class">Class teacher</option><option value="subject">Subject teacher</option></select></label>
      <fieldset className="class-checkbox-field"><legend>Assigned classes</legend>{workspace.classes.map((schoolClass) => <label key={schoolClass.id}><input type="checkbox" name="classIds" value={schoolClass.id} defaultChecked={(profile.classIds || []).includes(schoolClass.id)} />{classLabel(schoolClass)}</label>)}</fieldset>
      {teacherType === 'subject' && <fieldset className="class-checkbox-field"><legend>Subjects taught</legend>{allSubjects.map((subject) => <label key={subject}><input type="checkbox" name="subjects" value={subject} defaultChecked={(profile.subjects || []).includes(subject) || profile.subject === subject} />{subject}</label>)}</fieldset>}
    </>}
  </div>{error && <div className="form-alert" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose}>Cancel</button><button className="button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button></div></form></section></div>;
}

function PeoplePage({ workspace, query, setQuery, user, onAdd, onBulkAdd, onViewStudentIdCard, onUpdate, onDelete }) {
  const [tab, setTab] = useState('students');
  const [profileMember, setProfileMember] = useState(null);
  const [bulkStudentImportOpen, setBulkStudentImportOpen] = useState(false);
  const [idCardViews, setIdCardViews] = useState([]);
  const [idCardViewsUnavailable, setIdCardViewsUnavailable] = useState(false);
  const [idCardViewsLoading, setIdCardViewsLoading] = useState(false);
  const [idCardViewsReload, setIdCardViewsReload] = useState(0);
  const search = query.trim().toLowerCase();
  const teacherProfile = user.role === 'teacher' && workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
  const teacherClasses = new Set(workspace.classes.filter((item) => teacherProfile?.classIds?.includes(item.id)).map((item) => classLabel(item).trim().toLowerCase()));
  const directoryStudents = user.role === 'teacher' ? workspace.students.filter((item) => teacherClasses.has((item.className || '').trim().toLowerCase())) : workspace.students;
  const students = directoryStudents.filter((item) => `${item.name} ${item.className} ${item.gender || ''} ${(item.subjects || []).join(' ')}`.toLowerCase().includes(search));
  const staff = workspace.staff.filter((item) => `${item.name} ${item.email} ${item.role}`.toLowerCase().includes(search));
  const canEdit = ['admin', 'super-admin'].includes(user.role);
  const isSubjectTeacher = user.role === 'teacher' && teacherProfile?.teacherType === 'subject';
  const canManageProfiles = canEdit || (user.role === 'teacher' && !isSubjectTeacher);
  const canAddStudent = canEdit || (user.role === 'teacher'
    && teacherProfile?.teacherType === 'class'
    && (teacherProfile.classIds || []).length > 0);
  const filteredStaff = staff.filter((item) => item.role === (tab === 'teachers' ? 'teacher' : 'parent'));
  const addLabel = tab === 'students' ? 'student' : tab === 'teachers' ? 'teacher' : 'parent';
  const tabs = [
    ['students', `Students  ·  ${students.length}`],
    ...(canEdit ? [['teachers', `Teachers  ·  ${staff.filter((item) => item.role === 'teacher').length}`]] : []),
    ...(!isSubjectTeacher ? [['parents', `Parents  ·  ${staff.filter((item) => item.role === 'parent').length}`]] : []),
  ];
  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    let active = true;
    setIdCardViewsLoading(true);
    setIdCardViewsUnavailable(false);
    getSchoolStudentIdCardViewStatus()
      .then((views) => { if (active) setIdCardViews(views); })
      .catch(() => { if (active) setIdCardViewsUnavailable(true); })
      .finally(() => { if (active) setIdCardViewsLoading(false); });
    return () => { active = false; };
  }, [user.role, user.uid, workspace.students.length, idCardViewsReload]);
  const idCardViewsByStudent = new Map(idCardViews.map((view) => [String(view.studentId), view]));
  return <>
    <PageHeading
      eyebrow="SCHOOL DIRECTORY"
      title="People"
      description={isSubjectTeacher ? 'View students in your assigned classes.' : 'Manage students, teachers, and parents in your school.'}
      actions={(canEdit || (tab === 'students' && canAddStudent)) && (tab === 'students' && canAddStudent
        ? <div className="people-add-actions">
            {['admin', 'teacher'].includes(user.role) && <button className="button-secondary" type="button" onClick={() => setBulkStudentImportOpen(true)}>Import students (Excel)</button>}
            <PrimaryButton onClick={() => onAdd('student')}>Add student</PrimaryButton>
          </div>
        : <PrimaryButton onClick={() => onAdd(addLabel)}>Add {addLabel}</PrimaryButton>)}
    />
    {!isSubjectTeacher && user.classParentsUnavailable && <div className="notice-banner"><CircleHelp size={16} />The parent directory is unavailable because its database function is missing. Apply the latest database migrations and reload this page.</div>}
    <div className="toolbar">
      <div className="segmented-tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'selected' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      <label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people" /></label>
    </div>
    <Panel
      title={tab === 'students' ? 'Students' : tab === 'teachers' ? 'Teachers' : 'Parents'}
      link={canEdit && tab === 'students' ? (idCardViewsLoading ? 'Checking ID cards…' : 'Refresh ID-card status') : ''}
      onClick={() => setIdCardViewsReload((current) => current + 1)}
      className="table-panel"
    >
      {tab === 'students'
        ? students.length
          ? <PeopleTable headings={['Student', 'Gender', 'Class', 'Subjects', ...(!isSubjectTeacher ? ['Parent / guardian'] : []), 'Status', ...(canEdit ? ['ID card'] : []), ...(canManageProfiles ? ['Actions'] : [])]} rows={students.map((item) => {
            const cardView = idCardViewsByStudent.get(String(item.authUid || ''))
              || idCardViewsByStudent.get(String(item.id || ''));
            return [
            <span className="person-cell"><i className="table-avatar avatar-green">{item.name.slice(0, 1)}</i><strong>{item.name}</strong></span>,
            item.gender || '-',
            item.className,
            item.subjects?.length ? item.subjects.join(', ') : '-',
            ...(!isSubjectTeacher ? [item.parentName || '-'] : []),
            <span className="status-tag status-active">{item.status || 'Active'}</span>,
            ...(canEdit ? [idCardViewsUnavailable
              ? <span className="status-tag status-pending" title="Refresh ID-card status to try again.">Status unavailable</span>
              : cardView?.viewedAt
                ? <button className="text-link" type="button" onClick={() => onViewStudentIdCard(item, true)}>View ID card</button>
                : <span className="status-tag status-pending">{idCardViewsLoading ? 'Checking…' : 'Waiting for parent'}</span>] : []),
            ...(canManageProfiles ? [<div className="row-actions"><button className="text-link" onClick={() => setProfileMember({ member: item, role: 'student' })}>View / edit</button>{canEdit && <button className="text-link delete-link" onClick={() => onDelete(item, 'student')}><Trash2 size={14} />Delete</button>}</div>] : []),
          ];})} />
          : <EmptyState title="No students added" text="Add a student to start building your school register." action={canEdit ? 'Add a student' : ''} onClick={() => onAdd('student')} />
        : filteredStaff.length
          ? <PeopleTable headings={[tab === 'teachers' ? 'Teacher' : 'Parent / guardian', 'Email address', 'Phone', 'Status', ...(canManageProfiles ? ['Actions'] : [])]} rows={filteredStaff.map((item) => [
            <span className="person-cell"><i className="table-avatar avatar-blue">{item.name.slice(0, 1)}</i><strong>{item.name}</strong></span>,
            item.email,
            item.phone || '-',
            <span className="status-tag status-active">{item.status || 'Active'}</span>,
            ...(canManageProfiles
              ? [<div className="row-actions">
                  {(item.role === 'parent' || (item.role === 'teacher' && canEdit)) && <button className="text-link" onClick={() => setProfileMember({ member: item, role: item.role })}>View / edit</button>}
                  {canEdit && <button className="text-link delete-link" onClick={() => onDelete(item, item.role)}><Trash2 size={14} />Delete</button>}
                </div>]
              : []),
          ])} />
          : <EmptyState title={`No ${tab} added`} text={`School ${tab} will appear here once they have been added.`} action={canEdit ? `Add a ${tab === 'teachers' ? 'teacher' : 'parent'}` : ''} onClick={() => onAdd(tab === 'teachers' ? 'teacher' : 'parent')} />}
    </Panel>
    {profileMember && <MemberProfileDialog
      profile={profileMember.member}
      role={profileMember.role}
      workspace={workspace}
      user={user}
      onClose={() => setProfileMember(null)}
      onSave={async (update) => {
        await onUpdate({
          authUid: profileMember.member.authUid || profileMember.member.id,
          memberId: profileMember.member.id,
          role: profileMember.role,
          ...update,
        });
        setProfileMember(null);
      }}
    />}
    {bulkStudentImportOpen && <BulkStudentImportDialog
      workspace={workspace}
      user={user}
      onClose={() => setBulkStudentImportOpen(false)}
      onImport={onBulkAdd}
    />}
  </>;
}

const STUDENT_IMPORT_FIELDS = ['name', 'gender', 'dateofbirth', 'stateoforigin', 'classname', 'subjects', 'parentname', 'parentphone', 'password'];
function BulkStudentImportDialog({ workspace, user, onClose, onImport }) {
  const [fileName, setFileName] = useState('');
  const [studentRows, setStudentRows] = useState([]);
  const [fileError, setFileError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const validRows = studentRows.filter((row) => row.errors.length === 0);
  const invalidRows = studentRows.filter((row) => row.errors.length > 0);

  const downloadTemplate = async () => {
    setFileError('');
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const blob = await writeXlsxFile([
        ['name', 'gender', 'dateOfBirth', 'stateOfOrigin', 'className', 'subjects', 'parentName', 'parentPhone', 'password'],
        ['Example Student 1 (replace or delete)', 'Male', 'YYYY-MM-DD', 'Example State', 'EXISTING CLASS NAME', 'Mathematics|English', 'Example Parent', '08000000000', ''],
        ['Example Student 2 (replace or delete)', 'Female', 'YYYY-MM-DD', 'Example State', 'EXISTING CLASS NAME', 'Mathematics|English', 'Example Parent', '08000000000', ''],
      ], { sheet: 'Students' }).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'edu-meet-student-import-template.xlsx';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setFileError(error instanceof Error ? `Could not create the Excel template. ${error.message}` : 'Could not create the Excel template.');
    }
  };

  const readStudentFile = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setFileName(file.name);
    setStudentRows([]);
    setFileError('');
    setImportResult(null);
    try {
      const isExcel = /\.xlsx$/i.test(file.name);
      if (!isExcel && !/\.csv$/i.test(file.name)) {
        throw new Error('Choose an Excel workbook (.xlsx) or a CSV file.');
      }
      let records;
      if (isExcel) {
        const { default: readXlsxFile } = await import('read-excel-file/browser');
        const sheets = await readXlsxFile(file, { dateFormat: 'yyyy-mm-dd' });
        records = sheets.find((sheet) => sheet.sheet === 'Students')?.data || sheets[0]?.data || [];
      } else {
        records = parseCsvRows(await file.text());
      }
      if (!records.length) throw new Error(`The selected ${isExcel ? 'Excel' : 'CSV'} file is empty.`);
      const headerIndexes = new Map();
      records[0].forEach((cell, index) => {
        const value = String(cell ?? '');
        const normalizedHeader = value.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        const key = normalizedHeader.includes('class')
          ? 'classname'
          : normalizedHeader;
        if (headerIndexes.has(key)) throw new Error(`The file contains a duplicate "${value}" column.`);
        headerIndexes.set(key, index);
      });
      const missingFields = STUDENT_IMPORT_FIELDS.filter((field) => !headerIndexes.has(field));
      if (missingFields.length) {
        const displayFields = { dateofbirth: 'dateOfBirth', stateoforigin: 'stateOfOrigin', classname: 'className', parentname: 'parentName', parentphone: 'parentPhone' };
        const detectedColumns = [...headerIndexes.keys()].join(', ') || 'none';
        throw new Error(`Missing columns: ${missingFields.map((field) => displayFields[field] || field).join(', ')}. Detected columns: ${detectedColumns}. Download the Excel template for the required headers.`);
      }

      const teacherProfile = user.role === 'teacher'
        ? workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email)
        : null;
      const parsedRows = records.slice(1).map((record, index) => {
        const errors = [];
        const valueAt = (field) => {
          const value = record[headerIndexes.get(field)];
          if (value instanceof Date) {
            return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
          }
          return String(value ?? '').trim();
        };
        const name = valueAt('name');
        const genderValue = valueAt('gender').toLowerCase();
        const gender = ['male', 'm'].includes(genderValue) ? 'Male' : ['female', 'f'].includes(genderValue) ? 'Female' : '';
        const dateOfBirth = valueAt('dateofbirth');
        const stateOfOrigin = valueAt('stateoforigin');
        const requestedClass = valueAt('classname');
        const subjects = [...new Set(valueAt('subjects').split('|').map((subject) => subject.trim()).filter(Boolean))];
        const parentName = valueAt('parentname');
        const parentPhone = valueAt('parentphone');
        const password = String(record[headerIndexes.get('password')] ?? '');
        const schoolClass = workspace.classes.find((item) =>
          classImportKey(classLabel(item)) === classImportKey(requestedClass));

        if (record.slice(records[0].length).some((value) => String(value ?? '').trim())) errors.push('has extra values after the last column');
        if (!name) errors.push('student name is required');
        if (!gender) errors.push('gender must be Male or Female');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)
          || Number.isNaN(new Date(`${dateOfBirth}T00:00:00.000Z`).getTime())
          || new Date(`${dateOfBirth}T00:00:00.000Z`).toISOString().slice(0, 10) !== dateOfBirth) {
          errors.push('date of birth must use YYYY-MM-DD');
        }
        if (!stateOfOrigin) errors.push('state of origin is required');
        if (!requestedClass) errors.push('class is required');
        else if (!schoolClass) errors.push(`class "${requestedClass}" does not match a school class`);
        else if (teacherProfile && !(teacherProfile.classIds || []).includes(schoolClass.id)) errors.push('class is not assigned to this teacher');
        if (!subjects.length) errors.push('at least one subject is required (separate subjects with |)');
        if (!parentName) errors.push('parent or guardian name is required');
        if (!parentPhone) errors.push('parent phone number is required');
        if (password.length < 8) errors.push('password must contain at least 8 characters');

        return {
          rowNumber: index + 2,
          name: name || 'Unnamed student',
          errors,
          values: {
            name,
            gender,
            dateOfBirth,
            stateOfOrigin,
            className: schoolClass ? classLabel(schoolClass) : requestedClass,
            subjects,
            parentName,
            parentPhone,
            password,
          },
        };
      });
      if (!parsedRows.length) throw new Error(`The ${isExcel ? 'Excel' : 'CSV'} file contains headers but no student rows.`);
      setStudentRows(parsedRows);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'Could not read the selected student file.');
    }
  };

  const importStudents = async () => {
    setBusy(true);
    setProgress(0);
    setFileError('');
    try {
      const result = await onImport(validRows.map((row) => ({ ...row.values, rowNumber: row.rowNumber })), setProgress);
      setImportResult(result);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'Could not import the students.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <section className="modal-card bulk-student-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-student-title">
      <header className="modal-header">
        <div><span className="eyebrow">SCHOOL DIRECTORY</span><h2 id="bulk-student-title">Import students in bulk</h2></div>
        <button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Close dialog"><X size={19} /></button>
      </header>
      <div className="bulk-student-content">
        <p>Upload an Excel workbook (.xlsx) or CSV with each student's required details: name, gender, date of birth (YYYY-MM-DD), state of origin, class, subjects, parent name and phone, and an 8+ character password. Use the first worksheet named Students or the first worksheet in the workbook. The Excel template includes two example rows; replace them with real student details or delete them before importing. Example rows are intentionally invalid until completed. Use the exact class name shown in the school register; separate multiple subjects with a vertical bar (|). Student photos can be added later. The file contains private student information and passwords, so store it securely.</p>
        <div className="bulk-student-controls">
          <button className="button-secondary" type="button" onClick={downloadTemplate}>Download Excel template</button>
          <label className="bulk-csv-file">Choose Excel or CSV file<input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={busy} onChange={readStudentFile} /></label>
          {fileName && <small>{fileName}</small>}
        </div>
        {fileError && <div className="form-alert" role="alert">{fileError}</div>}
        {studentRows.length > 0 && <>
          <p className="bulk-preview-count">{validRows.length} valid row{validRows.length === 1 ? '' : 's'} ready to add; {invalidRows.length} invalid row{invalidRows.length === 1 ? '' : 's'} will be skipped.</p>
          <div className="bulk-preview-scroll">
            <table className="bulk-preview-table">
              <thead><tr><th>Row</th><th>Student</th><th>Class</th><th>Subjects</th><th>Validation</th></tr></thead>
              <tbody>{studentRows.slice(0, 12).map((row) => <tr key={row.rowNumber} className={row.errors.length ? 'bulk-row-invalid' : ''}>
                <td>{row.rowNumber}</td><td>{row.name}</td><td>{row.values.className}</td><td>{row.values.subjects.join(', ')}</td>
                <td>{row.errors.length ? row.errors.join('; ') : 'Ready'}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {studentRows.length > 12 && <small className="bulk-preview-note">Showing the first 12 rows; all {studentRows.length} rows are checked and valid rows will be imported.</small>}
        </>}
        {busy && <p className="bulk-progress" role="status">Adding student {progress} of {validRows.length}…</p>}
        {importResult && <section className="bulk-import-result" role="status">
          <strong>{importResult.created.length} student{importResult.created.length === 1 ? '' : 's'} added successfully.</strong>
          {importResult.created.length > 0 && <div className="bulk-result-list">{importResult.created.map((student) => <span key={student.id}>{student.name} · {student.admissionNumber}</span>)}</div>}
          {importResult.failed.length > 0 && <ul>{importResult.failed.map((failure) => <li key={`${failure.rowNumber}-${failure.name}`}>Row {failure.rowNumber}, {failure.name}: {failure.message}</li>)}</ul>}
          {!importResult.cacheSaved && <p className="form-alert" role="alert">The students were created on the server, but this device could not update its offline copy.</p>}
        </section>}
      </div>
      <div className="modal-actions bulk-student-actions">
        <button className="button-secondary" type="button" onClick={onClose} disabled={busy}>Close</button>
        <button className="button-primary" type="button" onClick={importStudents} disabled={busy || !validRows.length || Boolean(importResult)}>
          {busy ? `Adding ${progress}/${validRows.length}…` : importResult ? 'Import complete' : `Add ${validRows.length} valid student${validRows.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </section>
  </div>;
}

function PeopleTable({ headings, rows }) { return <div className="table-scroll"><table><thead><tr>{headings.map((item) => <th key={item}>{item}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>; }
function ClassesPage({ workspace, onAdd }) {
  return <><PageHeading eyebrow="ACADEMICS" title="Classes" description="Organize class groups and keep student assignments up to date." actions={<PrimaryButton onClick={onAdd}>Add a class</PrimaryButton>} /><div className="metric-grid compact-metrics"><MetricCard label="Classes" value={workspace.classes.length} note="Across all school sections" icon={BookOpen} tone="blue" /><MetricCard label="Assigned students" value={workspace.students.filter((item) => item.className).length} note="Students with a class" icon={GraduationCap} tone="green" /><MetricCard label="Teachers" value={workspace.staff.filter((item) => item.role === 'teacher').length} note="School teaching staff" icon={Users} tone="amber" /></div><Panel title="Class register" className="table-panel">{workspace.classes.length ? <PeopleTable headings={['Class', 'School section', 'Students', 'Capacity', 'Status']} rows={workspace.classes.map((schoolClass) => [<span className="person-cell"><i className="table-avatar avatar-blue"><BookOpen size={15} /></i><strong>{classLabel(schoolClass)}</strong></span>, schoolClass.stage || '"', workspace.students.filter((student) => student.className?.toLowerCase() === classLabel(schoolClass).toLowerCase()).length, schoolClass.capacity || '"', <span className="status-tag status-active">{schoolClass.status || 'Active'}</span>])} /> : <EmptyState title="No classes set up" text="Create class groups before registering students and planning timetables." action="Add a class" onClick={onAdd} />}</Panel></>;
}
function AttendancePage({ workspace, user, onMark, onMarkClassroom, onMarkStaff }) {
  const teacherProfile = user.role === 'teacher' && workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
  const isSubjectTeacher = user.role === 'teacher' && teacherProfile?.teacherType === 'subject';
  const canMarkSchool = user.role === 'teacher' && teacherProfile?.teacherType === 'class';
  const canMarkClassroom = isSubjectTeacher;
  const canMarkStaff = ['admin', 'super-admin'].includes(user.role);
  const [tab, setTab] = useState(isSubjectTeacher ? 'classroom' : 'school');
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedClassId, setSelectedClassId] = useState(user.role === 'teacher' ? teacherProfile?.classIds?.[0] || 'all' : 'all');
  const [selectedSubject, setSelectedSubject] = useState(teacherProfile?.subjects?.[0] || '');
  const availableClasses = workspace.classes.filter((item) => user.role !== 'teacher' || teacherProfile?.classIds?.includes(item.id));
  const classroomSubjects = [...new Set([
    ...COMMON_SUBJECTS,
    ...workspace.classTimetable.map((item) => item.subject),
    ...workspace.attendance.filter((item) => item.kind === 'classroom').map((item) => item.subject),
    ...workspace.staff.flatMap((item) => item.subjects || []),
  ].map((subject) => String(subject || '').trim()).filter(Boolean))].sort();
  const availableSubjects = isSubjectTeacher ? teacherProfile.subjects || [] : classroomSubjects;
  const activeSubject = availableSubjects.includes(selectedSubject) ? selectedSubject : availableSubjects[0] || '';
  const teacherClasses = new Set(workspace.classes.filter((item) => teacherProfile?.classIds?.includes(item.id)).map((item) => classLabel(item).trim().toLowerCase()));
  const linkedAdmissionNumbers = user.role === 'student' ? [user.admissionNumber] : user.role === 'parent' ? user.linkedStudentAdmissionNumbers || [] : [];
  const roleStudents = user.role === 'teacher'
    ? workspace.students.filter((item) => teacherClasses.has((item.className || '').trim().toLowerCase()))
    : linkedAdmissionNumbers.length
      ? workspace.students.filter((item) => linkedAdmissionNumbers.some((number) => number.toUpperCase() === item.admissionNumber.toUpperCase()))
      : ['admin', 'super-admin'].includes(user.role) ? workspace.students : [];
  const selectedClass = workspace.classes.find((item) => item.id === selectedClassId);
  const searchTerm = studentSearch.trim().toLowerCase();
  const visibleStudents = roleStudents.filter((student) => selectedClassId === 'all'
    || !selectedClassId
    || classLabel(selectedClass || {}).trim().toLowerCase() === String(student.className || '').trim().toLowerCase())
    .filter((student) => user.role !== 'admin' || !searchTerm
      || `${student.name} ${student.className || ''}`.toLowerCase().includes(searchTerm));
  const visibleStudentIds = new Set(visibleStudents.map((item) => item.id));
  const schoolDateRecords = workspace.attendance.filter((item) => item.date === selectedDate
    && item.kind !== 'staff' && item.kind !== 'classroom' && visibleStudentIds.has(item.studentId));
  const classroomDateRecords = workspace.attendance.filter((item) => item.date === selectedDate
    && item.kind === 'classroom'
    && item.subject === activeSubject
    && (selectedClassId === 'all' || item.classId === selectedClassId)
    && visibleStudentIds.has(item.studentId));
  const visibleStaff = workspace.staff.filter((item) => item.role === 'teacher');
  const dateStaffRecords = workspace.attendance.filter((item) => item.kind === 'staff' && item.date === selectedDate);
  const schoolTab = tab === 'school';
  const classroomTab = tab === 'classroom';
  const staffTab = tab === 'staff';
  const dateRows = staffTab ? dateStaffRecords : classroomTab ? classroomDateRecords : schoolDateRecords;
  const rowCount = staffTab ? visibleStaff.length : visibleStudents.length;
  const canMark = schoolTab ? canMarkSchool : classroomTab && canMarkClassroom;
  const attendanceTitle = staffTab
    ? 'Teacher attendance'
    : classroomTab ? `Classroom attendance${activeSubject ? ` · ${activeSubject}` : ''}` : 'School attendance';
  const getStudentRecord = (student) => dateRows.find((item) => item.studentId === student.id
    && (!classroomTab || item.classId === selectedClassId || selectedClassId === 'all'));
  return <>
    <PageHeading
      eyebrow={classroomTab ? 'CLASSROOM REGISTER' : 'DAILY REGISTER'}
      title="Attendance"
      description={classroomTab
        ? 'Subject teachers record attendance for each assigned class and subject.'
        : 'Class teachers record the daily school attendance register.'}
      actions={<div className="attendance-filters">
        {user.role === 'admin' && !staffTab && <label className="search-box attendance-student-search"><Search size={16} /><input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Search student name" /></label>}
        {(user.role === 'admin' || (user.role === 'teacher' && availableClasses.length > 1)) && !staffTab && <label className="attendance-date-picker">Class<select value={selectedClassId} onChange={(event) => setSelectedClassId(event.target.value)}>{user.role === 'admin' && <option value="all">All classes</option>}{availableClasses.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}</select></label>}
        {classroomTab && <label className="attendance-date-picker">Subject<select value={activeSubject} onChange={(event) => setSelectedSubject(event.target.value)}>{availableSubjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>}
        {!staffTab && <label className="attendance-date-picker">Record date<input type="date" value={selectedDate} max={todayKey()} onChange={(event) => setSelectedDate(event.target.value)} /></label>}
      </div>}
    />
    {canMarkStaff && <div className="segmented-tabs section-tabs">
      <button className={schoolTab ? 'selected' : ''} onClick={() => setTab('school')}>School attendance</button>
      <button className={classroomTab ? 'selected' : ''} onClick={() => setTab('classroom')}>Classroom attendance</button>
      <button className={staffTab ? 'selected' : ''} onClick={() => setTab('staff')}>Teacher attendance</button>
    </div>}
    <div className="metric-grid compact-metrics">
      <MetricCard label="Present" value={dateRows.filter((item) => item.status === 'Present').length} note={formattedDate(selectedDate)} icon={Check} tone="green" />
      <MetricCard label="Absent" value={dateRows.filter((item) => item.status === 'Absent').length} note={formattedDate(selectedDate)} icon={X} tone="coral" />
      <MetricCard label="Not marked" value={Math.max(0, rowCount - dateRows.length)} note="Awaiting attendance" icon={ClipboardCheck} tone="amber" />
    </div>
    {staffTab ? <Panel title={`${attendanceTitle} · ${formattedDate(selectedDate)}`} className="table-panel">
      {visibleStaff.length ? <div className="table-scroll"><table><thead><tr><th>Teacher</th><th>Staff ID</th><th>Status</th><th>Time marked</th>{canMarkStaff && <th>Update status</th>}</tr></thead><tbody>{visibleStaff.map((teacher) => {
        const record = dateStaffRecords.find((item) => item.staffId === (teacher.authUid || teacher.id));
        return <tr key={teacher.id}><td><span className="person-cell"><i className="table-avatar avatar-blue">{teacher.name.slice(0, 1)}</i><strong>{teacher.name}</strong></span></td><td>{teacher.staffId || '"'}</td><td>{record ? <span className={`status-tag ${record.status === 'Present' ? 'status-active' : record.status === 'Absent' ? 'status-danger' : 'status-info'}`}>{record.status}</span> : <span className="status-tag status-pending">Not marked</span>}</td><td>{formattedTime(record?.markedAt)}</td>{canMarkStaff && <td><div className="attendance-actions">{['Present', 'Absent', 'Late', 'Excused'].map((status) => <button key={status} className={`attendance-chip ${record?.status === status ? 'chosen' : ''}`} onClick={() => onMarkStaff(teacher, status, selectedDate)}>{status}</button>)}</div></td>}</tr>;
      })}</tbody></table></div> : <EmptyState title="No teachers added" text="Add teachers to take their daily attendance." />}
    </Panel> : <Panel title={`${attendanceTitle} · ${formattedDate(selectedDate)}`} className="table-panel">
      {visibleStudents.length ? <div className="table-scroll"><table><thead><tr><th>Student</th><th>Class</th>{classroomTab && <th>Subject</th>}<th>Status</th><th>Time marked</th>{canMark && <th>Update status</th>}</tr></thead><tbody>{visibleStudents.map((student) => {
        const record = getStudentRecord(student);
        return <tr key={student.id}><td><span className="person-cell"><i className="table-avatar avatar-green">{student.name.slice(0, 1)}</i><strong>{student.name}</strong></span></td><td>{student.className || '"'}</td>{classroomTab && <td>{activeSubject || '"'}</td>}<td>{record ? <span className={`status-tag ${record.status === 'Present' ? 'status-active' : record.status === 'Absent' ? 'status-danger' : 'status-info'}`}>{record.status}</span> : <span className="status-tag status-pending">Not marked</span>}</td><td>{formattedTime(record?.markedAt)}</td>{canMark && <td><div className="attendance-actions">{['Present', 'Absent', 'Late', 'Excused'].map((status) => <button key={status} className={`attendance-chip ${record?.status === status ? 'chosen' : ''}`} onClick={() => classroomTab
          ? onMarkClassroom(student, status, selectedDate, selectedClassId, activeSubject)
          : onMark(student, status, selectedDate)}>{status}</button>)}</div></td>}</tr>;
      })}</tbody></table></div> : <EmptyState title={user.role === 'admin' && searchTerm ? 'No matching students' : 'Your register is ready'} text={user.role === 'admin' && searchTerm ? 'Try another student name or class.' : 'Add students to this school workspace to start recording attendance.'} />}
    </Panel>}
    <div className="attendance-legend"><span><i className="legend-dot dot-green" /> Present</span><span><i className="legend-dot dot-red" /> Absent</span><span><i className="legend-dot dot-amber" /> Late</span><span><i className="legend-dot dot-blue" /> Excused</span></div>
  </>;
}
const SCHEME_OF_WORK_PDF = `${import.meta.env.BASE_URL}Complete-Scheme-of-Work-JSS-n-SSS-New.pdf`;
function SchemeOfWorkPage() {
  return <>
    <PageHeading
      eyebrow="CURRICULUM DOCUMENT"
      title="Scheme of work"
      description="The complete JSS1-JSS3 and SS1-SS3 scheme of work is available to every registered school."
    />
    <Panel title="Scheme of work document" className="table-panel scheme-pdf-panel">
      <div className="scheme-document-meta">
        <span><strong>Complete Scheme of Work - JSS and SSS</strong><small>Shared curriculum PDF · JSS1-JSS3 and SS1-SS3</small></span>
        <a className="button-secondary" href={SCHEME_OF_WORK_PDF} target="_blank" rel="noreferrer">Open PDF</a>
        <a className="button-primary" href={SCHEME_OF_WORK_PDF} download="Complete-Scheme-of-Work-JSS-n-SSS-New.pdf">Download</a>
      </div>
      <iframe className="scheme-pdf-viewer" src={`${SCHEME_OF_WORK_PDF}#toolbar=1&navpanes=1`} title="Scheme of work PDF" />
    </Panel>
  </>;
}
function SchedulePage({ workspace, onAdd, user }) {
  const [tab, setTab] = useState('timetable');
  const student = workspace.students.find((item) => item.admissionNumber === user.admissionNumber) || user;
  const studentClass = workspace.classes.find((item) => classLabel(item).toLowerCase() === String(student.className || '').toLowerCase());
  const teacherProfile = user.role === 'teacher' && workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
  const teacherClassIds = teacherProfile?.classIds || [];
  const classLevel = (schoolClass) => /junior|senior|secondary/i.test(`${schoolClass?.stage || ''} ${schoolClass?.name || ''}`) ? 'Secondary' : 'Primary';
  const preferredClass = user.role === 'student'
    ? studentClass
    : user.role === 'teacher'
      ? workspace.classes.find((item) => teacherClassIds.includes(item.id))
      : workspace.classes.find((item) => classLevel(item) === 'Primary');
  const [schoolLevel, setSchoolLevel] = useState(classLevel(preferredClass));
  const [selectedClassId, setSelectedClassId] = useState(preferredClass?.id || '');
  const canSetTimetable = user.role === 'admin'
    || (user.role === 'teacher' && teacherProfile?.teacherType === 'class');
  const canSetAssessment = user.role === 'teacher';
  const availableClasses = workspace.classes.filter((item) => classLevel(item) === schoolLevel
    && (user.role !== 'teacher' || teacherClassIds.includes(item.id))
    && (user.role !== 'student' || item.id === studentClass?.id));
  const hasLevelClasses = (level) => workspace.classes.some((item) => classLevel(item) === level
    && (user.role !== 'teacher' || teacherClassIds.includes(item.id))
    && (user.role !== 'student' || item.id === studentClass?.id));
  const inTeacherScope = (item) => user.role !== 'teacher' || Boolean(teacherProfile && teacherClassIds.includes(item.classId)
    && (teacherProfile.teacherType !== 'subject' || (item.periodType && item.periodType !== 'Lesson') || teacherProfile.subjects?.includes(item.subject)));
  const timetable = workspace.classTimetable.filter((item) => item.classId === selectedClassId && inTeacherScope(item)).slice().sort((a, b) => a.startTime.localeCompare(b.startTime));
  const periodsByTime = [...new Set(timetable.map((item) => `${item.startTime}|${item.endTime}`))]
    .sort((first, second) => first.split('|')[0].localeCompare(second.split('|')[0]));
  const assessments = workspace.scheduledAssessments.filter((item) => (user.role !== 'student' || item.classId === studentClass?.id) && inTeacherScope(item)).slice().sort((a, b) => a.date.localeCompare(b.date));
  const canAdd = tab === 'timetable' ? canSetTimetable : canSetAssessment;
  const selectLevel = (level) => {
    setSchoolLevel(level);
    const firstClass = workspace.classes.find((item) => classLevel(item) === level
      && (user.role !== 'teacher' || teacherClassIds.includes(item.id))
      && (user.role !== 'student' || item.id === studentClass?.id));
    setSelectedClassId(firstClass?.id || '');
  };
  return <>
    <PageHeading eyebrow="ACADEMIC PLANNING" title="Timetable & assessments" description="Browse the weekly timetable by school level and class. Administrators publish periods; class teachers can add subjects and activities for their assigned classes; subject teachers schedule assessments." actions={<>{tab === 'timetable' && <button className="button-secondary" type="button" onClick={() => printPage('print-timetable')}><Printer size={15} />Print timetable</button>}{canAdd && <PrimaryButton onClick={() => onAdd(tab === 'timetable' ? 'period' : 'assessment')}>{tab === 'timetable' ? 'Set timetable' : 'Add assessment'}</PrimaryButton>}</>} />
    <div className="segmented-tabs section-tabs"><button className={tab === 'timetable' ? 'selected' : ''} onClick={() => setTab('timetable')}>Class timetable</button><button className={tab === 'assessments' ? 'selected' : ''} onClick={() => setTab('assessments')}>Tests & examinations</button></div>
    {tab === 'timetable' ? <>
      <div className="timetable-controls">
        <div className="segmented-tabs section-tabs"><button className={schoolLevel === 'Primary' ? 'selected' : ''} disabled={!hasLevelClasses('Primary')} onClick={() => selectLevel('Primary')}>Primary</button><button className={schoolLevel === 'Secondary' ? 'selected' : ''} disabled={!hasLevelClasses('Secondary')} onClick={() => selectLevel('Secondary')}>Secondary</button></div>
        <label className="timetable-class-select">Class<select value={selectedClassId} onChange={(event) => setSelectedClassId(event.target.value)}><option value="">Select a class</option>{availableClasses.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}</select></label>
      </div>
      {selectedClassId && periodsByTime.length
        ? <Panel title={`${schoolLevel}  ·  ${classLabel(workspace.classes.find((item) => item.id === selectedClassId) || {})}`} className="table-panel timetable-sheet-panel">
          <div className="timetable-sheet-scroll"><table className="timetable-sheet"><thead><tr><th>Time / period</th>{WEEK_DAYS.map((day) => <th key={day}>{day}</th>)}</tr></thead><tbody>{periodsByTime.map((periodKey, index) => {
            const [startTime, endTime] = periodKey.split('|');
            return <tr key={periodKey}><th scope="row"><span>Period {index + 1}</span>            <small>{startTime} - {endTime}</small></th>{WEEK_DAYS.map((day) => {
              const period = timetable.find((item) => item.day === day && item.startTime === startTime && item.endTime === endTime);
              return <td key={day}>{period ? <div className={`timetable-sheet-entry ${period.periodType && period.periodType !== 'Lesson' ? 'timetable-special-entry' : ''}`}><strong>{['Extra-curricular subject', 'School activity', 'Other'].includes(period.periodType) ? period.subject : period.periodType && period.periodType !== 'Lesson' ? period.periodType : period.subject}</strong>{period.teacherName && <small>{period.teacherName}</small>}</div> : <span className="timetable-sheet-empty">"</span>}</td>;
            })}</tr>;
          })}</tbody></table></div>
        </Panel>
        : <Panel title={`${schoolLevel} weekly timetable`} className="table-panel"><EmptyState title={selectedClassId ? 'No timetable periods yet' : 'Choose a class'} text={selectedClassId ? 'Your administrator will publish this class timetable here.' : 'Select a class to view its weekly timetable.'} action={canSetTimetable && selectedClassId ? 'Set timetable' : ''} onClick={() => onAdd('period')} /></Panel>}
    </> : <Panel title="Scheduled tests & examinations" className="table-panel">{assessments.length ? <PeopleTable headings={['Assessment', 'Class', 'Subject', 'Date', 'Time']} rows={assessments.map((item) => [`${item.kind}: ${item.title}`, classLabel(workspace.classes.find((schoolClass) => schoolClass.id === item.classId) || {}), item.subject, formattedDate(item.date), item.startTime || '"'])} /> : <EmptyState title="No upcoming assessments" text="Teachers can schedule tests and examinations for their assigned classes." action={canSetAssessment ? 'Add an assessment' : ''} onClick={() => onAdd('assessment')} />}</Panel>}
  </>;
}
function ResultsPage({ user, workspace, accessGrants = [], accessLoading = false, accessBusy = false, onPayAccess }) {
  const teacherProfile = user.role === 'teacher'
    ? workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email) || user.teacherProfile
    : null;
  const student = workspace.students.find((item) => item.authUid === user.uid || item.admissionNumber === user.admissionNumber) || user;
  const parentAdmissionNumbers = user.role === 'parent'
    ? [...new Set([
      ...(Array.isArray(user.linkedStudentAdmissionNumbers) ? user.linkedStudentAdmissionNumbers : []),
      user.linkedStudentAdmissionNumber,
      ...workspace.students.map((item) => item.admissionNumber),
    ].filter(Boolean).map((value) => String(value).trim().toUpperCase()))]
    : [];
  const [selectedParentAdmission, setSelectedParentAdmission] = useState(parentAdmissionNumbers[0] || '');
  const studentClass = workspace.classes.find((item) => classLabel(item).toLowerCase() === String(student.className || '').toLowerCase());
  const assignedClasses = user.role === 'teacher'
    ? workspace.classes.filter((item) => teacherProfile?.classIds?.includes(item.id))
    : workspace.classes;
  const [selectedClassId, setSelectedClassId] = useState(user.role === 'student'
    ? studentClass?.id || ''
    : assignedClasses[0]?.id || '');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [term, setTerm] = useState(workspace.profile.term || 'First term');
  const [session, setSession] = useState(workspace.profile.session || '2026/2027');
  const [caMaximum, setCaMaximum] = useState('40');
  const [examMaximum, setExamMaximum] = useState('60');
  const [results, setResults] = useState([]);
  const [publishedResultScopes, setPublishedResultScopes] = useState([]);
  const [publishedScopesLoading, setPublishedScopesLoading] = useState(false);
  const [scoreDrafts, setScoreDrafts] = useState({});
  const [studentRemark, setStudentRemark] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [classAverage, setClassAverage] = useState(null);
  const [classAverageLoading, setClassAverageLoading] = useState(false);
  const [classAverageError, setClassAverageError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    if (user.role === 'teacher' && teacherProfile?.teacherType !== 'class') {
      setResults([]);
      setError('Only class teachers can enter or review student results.');
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    listStudentResults()
      .then((items) => { if (active) { setResults(items); setError(''); } })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load student results.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, user.role, teacherProfile?.teacherType, accessGrants]);

  useEffect(() => {
    if (!['student', 'parent'].includes(user.role)) {
      setPublishedResultScopes([]);
      setPublishedScopesLoading(false);
      return undefined;
    }
    let active = true;
    setPublishedScopesLoading(true);
    listMyPublishedResultScopes()
      .then((scopes) => { if (active) setPublishedResultScopes(scopes); })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load released result periods.'); })
      .finally(() => { if (active) setPublishedScopesLoading(false); });
    return () => { active = false; };
  }, [user.uid, user.role]);

  const filteredResults = useMemo(() => results.filter((item) => item.class_id === selectedClassId
    && item.term === term && item.session === session), [results, selectedClassId, term, session]);
  const classStudents = useMemo(() => workspace.students.filter((item) => item.className?.toLowerCase()
    === classLabel(workspace.classes.find((schoolClass) => schoolClass.id === selectedClassId) || {}).toLowerCase())
    .slice().sort((first, second) => first.name.localeCompare(second.name)), [workspace.students, workspace.classes, selectedClassId]);
  const classSubjects = useMemo(() => [...new Set([
    ...workspace.classTimetable
      .filter((item) => item.classId === selectedClassId && (!item.periodType || item.periodType === 'Lesson'))
      .map((item) => item.subject),
    ...(workspace.students.find((item) => (item.authUid || item.id) === selectedStudentId)?.subjects || []),
    ...results.filter((item) => item.class_id === selectedClassId).map((item) => item.subject),
  ].map((item) => String(item || '').trim()).filter(Boolean))].sort(), [workspace.classTimetable, workspace.students, results, selectedClassId, selectedStudentId]);
  const selectedStudent = classStudents.find((item) => (item.authUid || item.id) === selectedStudentId) || classStudents[0];
  const selectedStudentKey = selectedStudent?.authUid || selectedStudent?.id || '';
  const selectedStudentResults = filteredResults.filter((item) => item.student_id === selectedStudentKey);
  const studentRemarkLocked = selectedStudentResults.some((item) => item.status === 'published');
  const pendingResults = filteredResults.filter((item) => item.status === 'pending_approval');
  const completePendingResults = pendingResults.filter((item) => item.ca_score !== null && item.ca_score !== undefined
    && item.exam_score !== null && item.exam_score !== undefined);
  const incompletePendingResults = pendingResults.filter((item) => item.ca_score === null || item.ca_score === undefined
    || item.exam_score === null || item.exam_score === undefined);
  const draftResults = filteredResults.filter((item) => item.status === 'draft');
  const publishedBroadsheet = filteredResults.filter((item) => item.status === 'published');
  const selectedParentResult = user.role === 'parent'
    ? results.find((item) => item.status === 'published'
      && item.admission_number?.toUpperCase() === selectedParentAdmission)
    : null;
  const selectedParentStudent = user.role === 'parent'
    ? workspace.students.find((item) => item.admissionNumber?.toUpperCase() === selectedParentAdmission)
      || (selectedParentResult ? {
        authUid: selectedParentResult.student_id,
        name: selectedParentResult.student_name,
        admissionNumber: selectedParentResult.admission_number,
        className: selectedParentResult.class_name,
      } : null)
    : null;
  const reportStudent = user.role === 'parent' ? selectedParentStudent : student;
  const reportStudentId = user.role === 'student'
    ? user.uid
    : user.role === 'parent'
      ? selectedParentResult?.student_id || selectedParentStudent?.authUid || selectedParentStudent?.id || ''
      : '';
  const publishedResults = results.filter((item) => item.status === 'published'
    && item.student_id === reportStudentId && item.term === term && item.session === session);
  const reportAdmissionNumber = String(reportStudent?.admissionNumber || user.admissionNumber || '').toUpperCase();
  const hasPublishedResult = publishedResultScopes.some((scope) => (
    String(scope.student_admission_number || '').toUpperCase() === reportAdmissionNumber
    && scope.term === term
    && scope.session === session
  ));
  const resultAccessPrice = Number(workspace.profile.resultAccessPrice || 0);
  const resultAccessGranted = accessGrants.some((grant) => grant.feature === 'results'
    && String(grant.student_admission_number || '').toUpperCase() === reportAdmissionNumber
    && grant.scope_key === resultAccessScopeKey(term, session));

  useEffect(() => {
    let active = true;
    setClassAverage(null);
    setClassAverageError('');
    if (!['student', 'parent'].includes(user.role) || !reportStudentId || !publishedResults.length) {
      setClassAverageLoading(false);
      return () => { active = false; };
    }

    setClassAverageLoading(true);
    getStudentReportClassAverage(reportStudentId, term, session)
      .then((average) => { if (active) setClassAverage(average); })
      .catch((averageError) => {
        if (active) setClassAverageError(averageError instanceof Error ? averageError.message : 'Could not load the class average.');
      })
      .finally(() => { if (active) setClassAverageLoading(false); });
    return () => { active = false; };
  }, [user.role, reportStudentId, term, session, publishedResults.length]);

  useEffect(() => {
    if (!classStudents.some((item) => (item.authUid || item.id) === selectedStudentId)) {
      setSelectedStudentId(classStudents[0]?.authUid || classStudents[0]?.id || '');
    }
  }, [classStudents, selectedStudentId]);

  useEffect(() => {
    const saved = new Map(selectedStudentResults.map((item) => [item.subject, item]));
    setStudentRemark(selectedStudentResults[0]?.student_remark || '');
    setScoreDrafts(Object.fromEntries(classSubjects.map((classSubject) => {
      const current = saved.get(classSubject);
      return [classSubject, {
        caScore: current?.ca_score ?? '',
        examScore: current?.exam_score ?? '',
        behaviorRating: current?.behavior_rating || 3,
        conductRating: current?.conduct_rating || 3,
        status: current?.status || '',
      }];
    })));
    if (selectedStudentResults.length) {
      setCaMaximum(String(selectedStudentResults[0].ca_max));
      setExamMaximum(String(selectedStudentResults[0].exam_max));
    }
  }, [selectedStudentKey, selectedClassId, term, session, classSubjects, results]);

  const updateScoreDraft = (classSubject, field, value) => {
    setSaveMessage('');
    setScoreDrafts((current) => ({ ...current, [classSubject]: { ...current[classSubject], [field]: value } }));
  };

  const saveTeacherResults = async (mode) => {
    if (user.role !== 'teacher' || teacherProfile?.teacherType !== 'class') {
      setError('Only class teachers can enter student results.');
      return;
    }
    if (term !== workspace.profile.term || session !== workspace.profile.session) {
      setError("Previous result periods are read-only. Return to the school's current term and session to enter scores.");
      return;
    }
    setError('');
    setSaveMessage('');
    setSaving(true);
    try {
      if (!selectedClassId || !selectedStudentKey || !term || !session) throw new Error('Choose a class, student, term, and session.');
      const caMax = Number(caMaximum);
      const examMax = Number(examMaximum);
      if (!Number.isFinite(caMax) || caMax <= 0 || !Number.isFinite(examMax) || examMax <= 0) {
        throw new Error('Maximum CA and exam scores must be greater than zero.');
      }
      if (!selectedStudent.authUid) throw new Error(`${selectedStudent.name} does not have a linked student account.`);
      if (!classSubjects.length) throw new Error('No subjects are scheduled for this class. Ask the administrator to add the class subjects to the timetable.');

      const editableSubjects = classSubjects.filter((classSubject) => scoreDrafts[classSubject]?.status !== 'published');
      if (mode === 'submit') {
        const incompleteSubject = editableSubjects.find((classSubject) => {
          const draft = scoreDrafts[classSubject] || {};
          return draft.caScore === '' || draft.examScore === '';
        });
        if (incompleteSubject) throw new Error(`Enter both scores for ${incompleteSubject} or save the student's work as a draft.`);
      }

      const entries = editableSubjects.flatMap((classSubject) => {
        const draft = scoreDrafts[classSubject] || {};
        if (mode === 'draft' && draft.caScore === '' && draft.examScore === '') return [];
        const caScore = draft.caScore === '' ? null : Number(draft.caScore);
        const examScore = draft.examScore === '' ? null : Number(draft.examScore);
        if (caScore !== null && (!Number.isFinite(caScore) || caScore < 0 || caScore > caMax)) {
          throw new Error(`${selectedStudent.name}'s ${classSubject} CA score must be between 0 and ${caMax}.`);
        }
        if (examScore !== null && (!Number.isFinite(examScore) || examScore < 0 || examScore > examMax)) {
          throw new Error(`${selectedStudent.name}'s ${classSubject} exam score must be between 0 and ${examMax}.`);
        }
        return [{
          school_id: user.schoolId,
          student_id: selectedStudent.authUid,
          student_name: selectedStudent.name,
          admission_number: selectedStudent.admissionNumber,
          class_id: selectedClassId,
          class_name: classLabel(workspace.classes.find((schoolClass) => schoolClass.id === selectedClassId) || {}),
          subject: classSubject,
          term,
          session,
          ca_score: caScore,
          ca_max: caMax,
          exam_score: examScore,
          exam_max: examMax,
          teacher_remark: '',
          student_remark: studentRemark.trim(),
          behavior_rating: Number(draft.behaviorRating) || 3,
          conduct_rating: Number(draft.conductRating) || 3,
          status: mode === 'draft' ? 'draft' : 'pending_approval',
          created_by: user.uid,
          updated_at: new Date().toISOString(),
        }];
      });
      if (!entries.length) throw new Error('Enter at least one score before saving a draft.');
      await saveStudentResults(entries);
      setSaveMessage(mode === 'draft' ? 'Draft saved. You can continue entering scores later.' : 'Complete results sent to the administrator for approval.');
      setReload((current) => current + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save student results.');
    } finally {
      setSaving(false);
    }
  };

  const publishResults = async () => {
    if (!selectedClassId || !completePendingResults.length) return;
    if (!window.confirm(`Approve and release ${completePendingResults.length} complete result${completePendingResults.length === 1 ? '' : 's'} for ${classLabel(workspace.classes.find((item) => item.id === selectedClassId) || {})}? Incomplete results will remain pending.`)) return;
    setError('');
    setSaving(true);
    try {
      const count = await publishClassStudentResults(selectedClassId, term, session, {});
      if (!count) throw new Error('No complete pending results were found to release.');
      setReload((current) => current + 1);
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'Could not release student results.');
    } finally {
      setSaving(false);
    }
  };

  const unlockTermResults = async () => {
    const unlocked = await onPayAccess('results', term, session, reportAdmissionNumber);
    if (unlocked) setReload((current) => current + 1);
  };
  const exportResultAsJpeg = async (elementId, fileName) => {
    setExportError('');
    setExporting(true);
    try {
      await downloadAsJpeg(document.getElementById(elementId), fileName);
    } catch (exportFailure) {
      setExportError(exportFailure instanceof Error ? exportFailure.message : 'Could not create the JPEG image.');
    } finally {
      setExporting(false);
    }
  };

  if (user.role === 'teacher' && teacherProfile?.teacherType !== 'class') {
    return <><PageHeading eyebrow="ACADEMIC RESULTS" title="Results entry unavailable" description="Only class teachers may enter or review student results." /><Panel title="Class teacher access"><EmptyState title="Subject teachers cannot enter results" text="Ask your school administrator to assign you as a class teacher if this responsibility should be changed." /></Panel></>;
  }

  if (user.role === 'student' || user.role === 'parent') {
    const report = publishedResults.slice().sort((first, second) => first.subject.localeCompare(second.subject));
    const totalScore = report.reduce((total, item) => total + Number(item.ca_score) + Number(item.exam_score), 0);
    const totalMaximum = report.reduce((total, item) => total + Number(item.ca_max) + Number(item.exam_max), 0);
    const overallPercentage = totalMaximum ? totalScore / totalMaximum * 100 : 0;
    const reportPosition = report.find((item) => item.class_position)?.class_position;
    const reportStudentIds = new Set([reportStudent?.id, reportStudent?.authUid, reportStudentId].filter(Boolean));
    const attendanceRows = workspace.attendance.filter((item) => reportStudentIds.has(item.studentId) && item.kind !== 'staff' && item.kind !== 'classroom');
    const presentDays = attendanceRows.filter((item) => ['Present', 'Late'].includes(item.status)).length;
    const reportClassName = report[0]?.class_name || reportStudent?.className || '"';
    const reportClass = workspace.classes.find((schoolClass) =>
      classLabel(schoolClass).trim().toLowerCase() === String(reportClassName).trim().toLowerCase());
    const classTeacher = workspace.staff.find((staffMember) =>
      staffMember.role === 'teacher'
      && staffMember.teacherType === 'class'
      && (staffMember.classIds || []).includes(reportClass?.id));
    const classTeacherName = classTeacher?.name || 'Class teacher';
    const attendancePercentage = attendanceRows.length ? Math.round((presentDays / attendanceRows.length) * 100) : null;
    const averageBehavior = report.length ? Math.round(report.reduce((sum, item) => sum + Number(item.behavior_rating || 0), 0) / report.length) : 0;
    const averageConduct = report.length ? Math.round(report.reduce((sum, item) => sum + Number(item.conduct_rating || 0), 0) / report.length) : 0;
    const reportMotto = workspace.profile.reportCardMotto || 'Education for a better tomorrow';
    const reportTemplate = ['academic-blue', 'modern', 'classic'].includes(workspace.profile.reportCardTemplate)
      ? workspace.profile.reportCardTemplate
      : 'academic-blue';
    const reportAccent = /^#[0-9A-F]{6}$/i.test(workspace.profile.reportCardAccent || '')
      ? workspace.profile.reportCardAccent
      : '#0752A0';
    return <>
      <PageHeading eyebrow="ACADEMIC RESULTS" title={user.role === 'parent' ? "Child's report card" : 'My report card'} description="Published results can be viewed here and downloaded as a JPEG image." actions={report.length > 0 && <button className="button-primary" type="button" disabled={exporting} onClick={() => exportResultAsJpeg('student-report-card', `${reportStudent?.name || 'student'}-${term}-${session}-result.jpg`)}><Download size={15} />{exporting ? 'Creating JPEG...' : 'Download JPEG'}</button>} />
      {exportError && <p className="form-alert" role="alert">{exportError}</p>}
      {user.role === 'parent' && parentAdmissionNumbers.length > 0 && <div className="result-filters student-result-filters"><label>Student<select value={selectedParentAdmission} onChange={(event) => setSelectedParentAdmission(event.target.value)}>{parentAdmissionNumbers.map((admissionNumber, index) => {
        const linkedStudent = workspace.students.find((item) => item.admissionNumber?.toUpperCase() === admissionNumber);
        const linkedResult = results.find((item) => item.admission_number?.toUpperCase() === admissionNumber);
        return <option key={admissionNumber} value={admissionNumber}>{linkedStudent?.name || linkedResult?.student_name || `Linked child ${index + 1}`}</option>;
      })}</select></label></div>}
      <div className="result-filters student-result-filters"><label>Term<select value={term} onChange={(event) => setTerm(event.target.value)}><option>First term</option><option>Second term</option><option>Third term</option></select></label><label>Session<input value={session} onChange={(event) => setSession(event.target.value)} /></label></div>
      {error && <p className="form-alert" role="alert">{error}</p>}
      {loading || accessLoading || publishedScopesLoading ? <Panel title="My results"><p className="quiet-empty">Loading published results…</p></Panel>
        : hasPublishedResult && !resultAccessGranted ? <Panel title={`${term} results  ·  ${session}`} className="student-access-panel"><p>This released result is locked until payment is confirmed.</p>{user.role === 'parent' ? <button className="button-primary" type="button" disabled={accessBusy} onClick={unlockTermResults}>{accessBusy ? 'Opening Paystack…' : `Pay ${money(500 + resultAccessPrice, 'NGN')} and view result`}</button> : <p className="quiet-empty">Ask your parent or guardian to pay for this result.</p>}</Panel>
        : report.length ? <article id="student-report-card" className={`report-card-print report-card-${reportTemplate}`} style={{ '--report-card-accent': reportAccent }}>
        {workspace.profile.logoDataUri && <img className="report-authentic-watermark" src={workspace.profile.logoDataUri} alt="" aria-hidden="true" />}
        <div className="report-authentic-stamp" aria-label="Original copy"><strong>ORIGINAL</strong><span>{schoolDisplayName(workspace, user)}</span><small>COPY</small></div>
        <header className="report-card-header">
          <div className="report-card-brand">{workspace.profile.logoDataUri && <img src={workspace.profile.logoDataUri} alt="" />}<span><small>{schoolDisplayName(workspace, user)}</small><h2>Academic Report Card</h2><p>{reportMotto}</p></span></div>
          <div className="report-card-session"><strong>{term}</strong><small>Session: {session}</small><small>Issued: {new Date().toLocaleDateString()}</small></div>
        </header>
        <div className="report-card-student">
          <span><small>Student name</small><strong>{reportStudent?.name || report[0].student_name}</strong></span>
          <span><small>Class</small><strong>{reportClassName}</strong></span>
          <span><small>Term / session</small><strong>{term}  ·  {session}</strong></span>
        </div>
        <div className="table-scroll"><table className="report-card-table"><thead><tr><th>S/N</th><th>Subjects</th><th>CA</th><th>Exam</th><th>Total</th><th>Grade</th><th>Grade description</th></tr></thead><tbody>{report.map((item, index) => {
          const total = Number(item.ca_score) + Number(item.exam_score);
          const maximum = Number(item.ca_max) + Number(item.exam_max);
          const percentage = resultPercentage(item);
          return <tr key={item.id}><td>{index + 1}</td><td>{item.subject}</td><td>{item.ca_score}/{item.ca_max}</td><td>{item.exam_score}/{item.exam_max}</td><td>{total}/{maximum}</td><td><strong>{gradeForPercentage(percentage)}</strong></td><td>{gradeDescription(percentage)}</td></tr>;
        })}</tbody></table></div>
        <div className="report-card-lower">
          <section className="report-card-summary"><h3>Summary</h3><div><span>Total score</span><strong>{totalScore.toLocaleString()} / {totalMaximum.toLocaleString()}</strong></div><div><span>Average score</span><strong>{overallPercentage.toFixed(1)}%</strong></div><div><span>Position</span><strong>{reportPosition ? ordinal(reportPosition) : '"'}</strong></div><div><span>Class average</span><strong>{classAverageLoading ? 'Calculating…' : classAverage === null ? '"' : `${classAverage.toFixed(1)}%`}</strong></div></section>
          <section className="report-card-teacher-remark"><h3>Teacher's remark</h3><p>{report[0]?.student_remark || 'No teacher remark provided.'}</p></section>
        </div>
        {classAverageError && <p className="form-alert" role="alert">{classAverageError}</p>}
        <div className="report-card-indicators"><div><h3>Student conduct</h3><strong>{ratingLabel(averageBehavior)}</strong></div><div><h3>Neatness</h3><strong>{ratingLabel(averageConduct)}</strong></div><div><h3>Attendance</h3><strong>{attendancePercentage === null ? '"' : `${attendancePercentage}%`}</strong></div></div>
        <section className="report-card-class-remark"><h3>Class teacher</h3><p>{classTeacherName}</p></section>
        <footer className="report-card-footer">
          <span>{reportMotto}</span>
          <div className="report-card-signatures">
            <div>
              {classTeacher?.teacherSignatureUrl && <img src={classTeacher.teacherSignatureUrl} alt="Class teacher signature" />}
              <strong>{classTeacherName}</strong>
              <small>Class teacher signature</small>
            </div>
            <div>
              {workspace.profile.adminSignatureUrl && <img src={workspace.profile.adminSignatureUrl} alt="Administrator signature" />}
              <strong>School Administrator</strong>
              <small>Administrator signature</small>
            </div>
          </div>
        </footer>
      </article> : user.role === 'parent' && parentAdmissionNumbers.length === 0 ? <Panel title="Children's results"><EmptyState title="No linked students" text="Ask your school administrator to link your parent account to a student." /></Panel>
        : user.role === 'parent' && resultAccessPrice > 0 ? <Panel title={`${term} results  ·  ${session}`}><EmptyState title="Report card not available" text="The report may not have been released yet. If result access has a fee, the linked student must unlock it before it appears here." /></Panel>
          : <Panel title={user.role === 'parent' ? "Child's results" : 'My results'}><EmptyState title="Results not released yet" text="The report card will appear here after the school administrator approves and releases the results." /></Panel>}
    </>;
  }

  const isTeacher = user.role === 'teacher';
  const isAdmin = user.role === 'admin';
  const selectedClass = workspace.classes.find((item) => item.id === selectedClassId);
  const classOptions = assignedClasses.filter((item) => !isTeacher || teacherProfile?.classIds?.includes(item.id));
  const isCurrentResultPeriod = term === workspace.profile.term && session === workspace.profile.session;
  const availableSessions = [...new Set([
    workspace.profile.session,
    ...results.filter((item) => item.class_id === selectedClassId).map((item) => item.session),
  ].filter(Boolean))].sort().reverse();
  const scoreLabel = (score, maximum) => score === null || score === undefined ? '"' : `${score}/${maximum}`;
  const historyRows = (items) => items.map((item) => {
    const complete = item.ca_score !== null && item.exam_score !== null;
    const percentage = complete ? resultPercentage(item) : null;
    return [
      item.student_name,
      item.subject,
      scoreLabel(item.ca_score, item.ca_max),
      scoreLabel(item.exam_score, item.exam_max),
      complete ? `${(Number(item.ca_score) + Number(item.exam_score)).toFixed(1)}  ·  ${gradeForPercentage(percentage)}` : 'Incomplete',
      <span className={`status-tag ${item.status === 'published' ? 'status-active' : item.status === 'draft' ? 'status-info' : 'status-pending'}`}>
        {item.status === 'published' ? 'Published' : item.status === 'draft' ? 'Draft' : 'Pending approval'}
      </span>,
    ];
  });
  const broadsheetSubjects = [...new Set([
    ...workspace.classTimetable
      .filter((item) => item.classId === selectedClassId && (!item.periodType || item.periodType === 'Lesson'))
      .map((item) => item.subject),
    ...publishedBroadsheet.map((item) => item.subject),
  ].map((item) => String(item || '').trim()).filter(Boolean))].sort();
  const broadsheetColumnWidths = { serial: 56, student: 190, gender: 82, subject: 94, total: 94, average: 92, grade: 70, position: 80 };
  const broadsheetTableMinWidth = broadsheetColumnWidths.serial
    + broadsheetColumnWidths.student
    + broadsheetColumnWidths.gender
    + broadsheetSubjects.length * broadsheetColumnWidths.subject
    + broadsheetColumnWidths.total
    + broadsheetColumnWidths.average
    + broadsheetColumnWidths.grade
    + broadsheetColumnWidths.position;
  const broadsheetStudents = [...new Map(publishedBroadsheet.map((item) => [
    item.student_id,
    workspace.students.find((student) => (student.authUid || student.id) === item.student_id) || {
      id: item.student_id,
      authUid: item.student_id,
      name: item.student_name,
      admissionNumber: item.admission_number,
      gender: '',
    },
  ])).values()].sort((first, second) => first.name.localeCompare(second.name));
  const broadsheetStudentSummaries = broadsheetStudents.map((student) => {
    const studentRows = publishedBroadsheet.filter((item) => item.student_id === (student.authUid || student.id));
    const earned = studentRows.reduce((total, item) => total + Number(item.ca_score || 0) + Number(item.exam_score || 0), 0);
    const maximum = studentRows.reduce((total, item) => total + Number(item.ca_max || 0) + Number(item.exam_max || 0), 0);
    const average = maximum ? earned / maximum * 100 : 0;
    return { student, earned, maximum, average };
  }).sort((first, second) => second.average - first.average);
  const broadsheetPositions = new Map(broadsheetStudentSummaries.map((summary, index) => [
    summary.student.authUid || summary.student.id,
    index + 1,
  ]));
  const broadsheetClassAverage = broadsheetStudentSummaries.length
    ? broadsheetStudentSummaries.reduce((total, item) => total + item.average, 0) / broadsheetStudentSummaries.length
    : 0;
  const broadsheetPassCount = broadsheetStudentSummaries.filter((item) => item.average >= 40).length;
  const broadsheetFailCount = broadsheetStudentSummaries.length - broadsheetPassCount;
  const broadsheetClassTeacher = workspace.staff.find((staffMember) =>
    staffMember.role === 'teacher'
    && staffMember.teacherType === 'class'
    && (staffMember.classIds || []).includes(selectedClassId));
  if (!isTeacher && !isAdmin) return <Panel title="Student results"><EmptyState title="Results are unavailable" text="This account does not have permission to access student report cards." /></Panel>;
  return <>
    <PageHeading eyebrow="ACADEMIC RESULTS" title={isTeacher ? 'Class results broadsheet' : 'Review and release results'} description={isTeacher ? 'Select a student to enter all class subjects, save a draft, or submit complete scores.' : 'Review results, approve completed submissions, and refer to published broadsheets.'} actions={<>{isAdmin && pendingResults.length > 0 && <span className="status-tag status-pending">{pendingResults.length} pending approval</span>}{publishedBroadsheet.length > 0 && <button className="button-primary" type="button" disabled={exporting} onClick={() => exportResultAsJpeg('class-results-broadsheet', `${selectedClass ? classLabel(selectedClass) : 'class'}-${term}-${session}-broadsheet.jpg`)}><Download size={15} />{exporting ? 'Creating JPEG…' : 'Download JPEG'}</button>}</>} />
    {exportError && <p className="form-alert" role="alert">{exportError}</p>}
    <div className="result-filters">
      <label>Class<select value={selectedClassId} onChange={(event) => setSelectedClassId(event.target.value)}><option value="">Select a class</option>{classOptions.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}</select></label>
      <label>Term<select value={term} onChange={(event) => setTerm(event.target.value)}><option>First term</option><option>Second term</option><option>Third term</option></select></label>
      <label>Session<input list="result-session-options" value={session} onChange={(event) => setSession(event.target.value)} /><datalist id="result-session-options">{availableSessions.map((availableSession) => <option key={availableSession} value={availableSession} />)}</datalist></label>
      {isTeacher && <label>Student<select value={selectedStudentId} onChange={(event) => setSelectedStudentId(event.target.value)}><option value="">Select a student</option>{classStudents.map((item) => <option key={item.id} value={item.authUid || item.id}>{item.name}</option>)}</select></label>}
      {isTeacher && <><label>CA maximum<input type="number" min="1" step="0.5" value={caMaximum} disabled={!isCurrentResultPeriod} onChange={(event) => setCaMaximum(event.target.value)} /></label><label>Exam maximum<input type="number" min="1" step="0.5" value={examMaximum} disabled={!isCurrentResultPeriod} onChange={(event) => setExamMaximum(event.target.value)} /></label></>}
    </div>
    {error && <p className="form-alert" role="alert">{error}</p>}
    {saveMessage && <div className="notice-banner"><Check size={16} />{saveMessage}</div>}
    {loading ? <Panel title="Results"><p className="quiet-empty">Loading results…</p></Panel>
      : <>
        {isTeacher && <Panel title={`Score entry  ·  ${selectedStudent?.name || 'Choose a student'}  ·  ${selectedClass ? classLabel(selectedClass) : 'Choose a class'}`} className="table-panel">
          {!selectedClassId || !selectedStudent ? <EmptyState title="Choose a class and student" text="Select a student to load every subject scheduled for their class." />
            : !classSubjects.length ? <EmptyState title="No class subjects found" text="Add the class subjects to the timetable before entering results." />
              : <div className="table-scroll"><table className="result-entry-table"><thead><tr><th>Subject</th><th>CA / {caMaximum || 0}</th><th>Exam / {examMaximum || 0}</th><th>Behaviour</th><th>Conduct</th><th>Status</th></tr></thead><tbody>{classSubjects.map((classSubject) => {
                const draft = scoreDrafts[classSubject] || {};
                const locked = draft.status === 'published';
                return <tr key={classSubject}><td>{classSubject}</td><td><input aria-label={`${classSubject} CA score`} type="number" min="0" max={caMaximum} step="0.5" value={draft.caScore} disabled={locked || !isCurrentResultPeriod} onChange={(event) => updateScoreDraft(classSubject, 'caScore', event.target.value)} /></td><td><input aria-label={`${classSubject} examination score`} type="number" min="0" max={examMaximum} step="0.5" value={draft.examScore} disabled={locked || !isCurrentResultPeriod} onChange={(event) => updateScoreDraft(classSubject, 'examScore', event.target.value)} /></td><td><select aria-label={`${classSubject} behaviour rating`} value={draft.behaviorRating} disabled={locked || !isCurrentResultPeriod} onChange={(event) => updateScoreDraft(classSubject, 'behaviorRating', event.target.value)}>{[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating}  ·  {ratingLabel(rating)}</option>)}</select></td><td><select aria-label={`${classSubject} conduct rating`} value={draft.conductRating} disabled={locked || !isCurrentResultPeriod} onChange={(event) => updateScoreDraft(classSubject, 'conductRating', event.target.value)}>{[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating}  ·  {ratingLabel(rating)}</option>)}</select></td><td>{locked ? <span className="status-tag status-active">Published</span> : draft.status === 'pending_approval' && (draft.caScore === '' || draft.caScore === null || draft.examScore === '' || draft.examScore === null) ? <span className="status-tag status-pending">CBT score · incomplete</span> : draft.status === 'pending_approval' ? <span className="status-tag status-pending">Pending approval</span> : draft.status === 'draft' ? <span className="status-tag status-info">Draft</span> : <span className="status-tag status-info">Not entered</span>}</td></tr>;
              })}</tbody></table></div>}
          {classSubjects.length > 0 && <>
            <label className="student-overall-remark">Teacher's remark for this student's result<textarea maxLength="1000" rows="3" value={studentRemark} disabled={studentRemarkLocked || !isCurrentResultPeriod} onChange={(event) => { setSaveMessage(''); setStudentRemark(event.target.value); }} placeholder="Write one overall remark for the student" /></label>
            {studentRemarkLocked && <p className="quiet-empty">This remark is locked because results for this student have already been published.</p>}
            <div className="results-grade-note">Grades: A 70-100 Excellent; B 60-69 Very Good; C 50-59 Good; D 45-49 Pass; E 40-44 Fair; F below 40 Fail. Incomplete scores can be saved as a draft and completed later.</div>{!isCurrentResultPeriod && <p className="quiet-empty">Previous terms and sessions are read-only.</p>}<div className="modal-actions"><span>{selectedStudentResults.filter((item) => item.status === 'pending_approval').length} pending approval</span><div className="result-save-actions"><button className="button-secondary" type="button" disabled={saving || !isCurrentResultPeriod} onClick={() => saveTeacherResults('draft')}>{saving ? 'Saving…' : 'Save draft'}</button><button className="button-primary" type="button" disabled={saving || !isCurrentResultPeriod} onClick={() => saveTeacherResults('submit')}>{saving ? 'Saving…' : 'Submit complete results'}</button></div></div>
          </>}
        </Panel>}

        {isAdmin && <Panel title={`Admin review  ·  ${selectedClass ? classLabel(selectedClass) : 'Choose a class'}`} className="table-panel">
          {!selectedClassId ? <EmptyState title="Choose a class" text="Select a class to review teacher-submitted results." />
            : pendingResults.length ? <>
              <div className="table-scroll"><table className="result-entry-table"><thead><tr><th>Student</th><th>Subject</th><th>CA</th><th>Exam</th><th>Total / grade</th><th>Ratings</th><th>Status</th></tr></thead><tbody>{pendingResults.map((item) => {
                const complete = item.ca_score !== null && item.exam_score !== null;
                const percentage = complete ? resultPercentage(item) : null;
                return <tr key={item.id}><td>{item.student_name}</td><td>{item.subject}</td><td>{scoreLabel(item.ca_score, item.ca_max)}</td><td>{scoreLabel(item.exam_score, item.exam_max)}</td><td>{complete ? `${(Number(item.ca_score) + Number(item.exam_score)).toFixed(1)}  ·  ${gradeForPercentage(percentage)} (${gradeDescription(percentage)})` : 'Incomplete'}</td><td>{ratingLabel(item.behavior_rating)} / {ratingLabel(item.conduct_rating)}</td><td>{complete ? 'Ready for approval' : 'Waiting for other component'}</td></tr>;
              })}</tbody></table></div>
              <div className="modal-actions"><span>{completePendingResults.length} complete · {incompletePendingResults.length} incomplete remain pending</span><button className="button-primary" type="button" disabled={saving || !completePendingResults.length} onClick={publishResults}>{saving ? 'Publishing…' : 'Approve and release complete results'}</button></div>
            </> : <EmptyState title="No results awaiting approval" text="Teacher submissions awaiting review will appear here." />}
        </Panel>}

        {isAdmin && draftResults.length > 0 && <Panel title="Teacher drafts  ·  not ready for approval" className="table-panel"><div className="table-scroll"><PeopleTable headings={['Student', 'Subject', 'CA', 'Exam', 'Status']} rows={historyRows(draftResults)} /></div></Panel>}

        <Panel title={`${isTeacher ? 'Current and previous' : 'Published'} results broadsheet  ·  ${selectedClass ? classLabel(selectedClass) : 'Choose a class'}`} className="table-panel">
          {publishedBroadsheet.length ? <article id="class-results-broadsheet" className="class-results-broadsheet">
            {workspace.profile.logoDataUri && <img className="broadsheet-authentic-watermark" src={workspace.profile.logoDataUri} alt="" aria-hidden="true" />}
            <div className="broadsheet-authentic-stamp" aria-label="Original copy"><strong>ORIGINAL</strong><span>{schoolDisplayName(workspace, user)}</span><small>COPY</small></div>
            <header className="broadsheet-header">
              <div className="broadsheet-logo">
                {workspace.profile.logoDataUri
                  ? <img src={workspace.profile.logoDataUri} alt="" />
                  : <span className="broadsheet-logo-mark"><GraduationCap size={28} /></span>}
              </div>
              <div className="broadsheet-school">
                <h2>{schoolDisplayName(workspace, user)}</h2>
                <p>{workspace.profile.motto || workspace.profile.reportCardMotto || 'Knowledge, Discipline and Excellence'}</p>
                <strong>{selectedClass ? classLabel(selectedClass) : 'Class'} Class Result Broadsheet</strong>
                <span>Academic Session: {session}</span>
              </div>
            </header>
            <div className="broadsheet-meta">
              <span>Class: <strong>{selectedClass ? classLabel(selectedClass) : '"'}</strong></span>
              <i />
              <span>Term: <strong>{term}</strong></span>
              <i />
              <span>Session: <strong>{session}</strong></span>
            </div>
            <div className="broadsheet-table-scroll" role="region" aria-label="Class results by subject; scroll horizontally to view all columns" tabIndex={0}>
              <table className="broadsheet-table" style={{ minWidth: broadsheetTableMinWidth }}>
                <colgroup>
                  <col style={{ width: broadsheetColumnWidths.serial }} />
                  <col style={{ width: broadsheetColumnWidths.student }} />
                  <col style={{ width: broadsheetColumnWidths.gender }} />
                  {broadsheetSubjects.map((subject) => <col key={subject} style={{ width: broadsheetColumnWidths.subject }} />)}
                  <col style={{ width: broadsheetColumnWidths.total }} />
                  <col style={{ width: broadsheetColumnWidths.average }} />
                  <col style={{ width: broadsheetColumnWidths.grade }} />
                  <col style={{ width: broadsheetColumnWidths.position }} />
                </colgroup>
                <thead><tr>
                  <th scope="col">S/N</th>
                  <th scope="col">Student&apos;s Name</th>
                  <th scope="col">Gender</th>
                  {broadsheetSubjects.map((subject) => <th key={subject} scope="col" title={subject}>{subject}</th>)}
                  <th scope="col" className="broadsheet-summary-heading">Total Score</th>
                  <th scope="col" className="broadsheet-summary-heading">Average (%)</th>
                  <th scope="col" className="broadsheet-summary-heading">Grade</th>
                  <th scope="col" className="broadsheet-summary-heading">Position</th>
                </tr></thead>
                <tbody>
                  {broadsheetStudentSummaries.map((summary, index) => {
                    const studentId = summary.student.authUid || summary.student.id;
                    const studentRows = publishedBroadsheet.filter((item) => item.student_id === studentId);
                    return <tr key={studentId}>
                      <td>{index + 1}</td>
                      <td className="broadsheet-student-name">{summary.student.name}</td>
                      <td>{summary.student.gender || '"'}</td>
                      {broadsheetSubjects.map((subject) => {
                        const subjectResult = studentRows.find((item) => item.subject === subject);
                        return <td key={subject}>{subjectResult ? (Number(subjectResult.ca_score) + Number(subjectResult.exam_score)).toFixed(1) : '"'}</td>;
                      })}
                      <td>{summary.earned.toFixed(1)}</td>
                      <td>{summary.average.toFixed(1)}%</td>
                      <td><strong>{gradeForPercentage(summary.average)}</strong></td>
                      <td>{ordinal(broadsheetPositions.get(studentId))}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <div className="broadsheet-summary-grid">
              <section className="broadsheet-summary-box">
                <h3>Grading Guide</h3>
                <div className="broadsheet-grading-grid">
                  <span><b>A</b><b>70 - 100</b><small>Excellent</small></span>
                  <span><b>B</b><b>60 - 69</b><small>Very Good</small></span>
                  <span><b>C</b><b>50 - 59</b><small>Good</small></span>
                  <span><b>D</b><b>45 - 49</b><small>Fair</small></span>
                  <span><b>E</b><b>40 - 44</b><small>Pass</small></span>
                  <span><b>F</b><b>0 - 39</b><small>Fail</small></span>
                </div>
              </section>
              <section className="broadsheet-summary-box">
                <h3>Class Summary</h3>
                <p><span>Total Students:</span><strong>{broadsheetStudentSummaries.length}</strong></p>
                <p><span>Total Pass:</span><strong>{broadsheetPassCount}</strong></p>
                <p><span>Total Fail:</span><strong>{broadsheetFailCount}</strong></p>
                <p><span>Class Average:</span><strong>{broadsheetClassAverage.toFixed(1)}%</strong></p>
              </section>
              <section className="broadsheet-summary-box broadsheet-class-teacher-box">
                <h3>Class Teacher</h3>
                <p><strong>{broadsheetClassTeacher?.name || 'Class teacher'}</strong></p>
              </section>
            </div>
            <footer className="broadsheet-signatures">
              <span className="broadsheet-signature-mark">
                {broadsheetClassTeacher?.teacherSignatureUrl && <img src={broadsheetClassTeacher.teacherSignatureUrl} alt="Class teacher signature" />}
                <strong>{broadsheetClassTeacher?.name || 'Class teacher'}</strong>
                <small>Class teacher signature</small>
              </span>
              <span className="broadsheet-signature-mark">
                {workspace.profile.adminSignatureUrl && <img src={workspace.profile.adminSignatureUrl} alt="Administrator signature" />}
                <strong>School Administrator</strong>
                <small>Administrator signature</small>
              </span>
              <span>Date: {new Date().toLocaleDateString()}</span>
            </footer>
          </article>
            : <EmptyState title="No published results for this selection" text="Choose another term or session to refer to an earlier broadsheet. Approved results remain available here." />}
        </Panel>
        {isTeacher && (draftResults.length > 0 || pendingResults.length > 0) && <Panel title="Saved work and pending approval" className="table-panel"><div className="table-scroll"><PeopleTable headings={['Student', 'Subject', 'CA', 'Exam', 'Total / grade', 'Status']} rows={historyRows([...draftResults, ...pendingResults])} /></div></Panel>}
      </>}
  </>;
}
function CbtPage({ workspace, user, onAdd, onEdit, onStart, onReview, onSubmit }) {
  const [selectedExam, setSelectedExam] = useState(null);
  const [selectedAdminExam, setSelectedAdminExam] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [submitError, setSubmitError] = useState('');
  const [startError, setStartError] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewingExamId, setReviewingExamId] = useState('');
  const [startingExamId, setStartingExamId] = useState('');
  const [attemptExpiresAt, setAttemptExpiresAt] = useState('');
  const [timerNow, setTimerNow] = useState(Date.now());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const autoSubmitTriggered = useRef(false);
  const canCreate = user.role === 'teacher';
  const canViewResults = ['admin', 'teacher'].includes(user.role);
  const priorAttempt = selectedExam && workspace.cbtAttempts.find((attempt) => attempt.exam_id === selectedExam.id);
  const remainingSeconds = attemptExpiresAt
    ? Math.max(0, Math.ceil((new Date(attemptExpiresAt).getTime() - timerNow) / 1000))
    : null;
  const exams = workspace.cbtExams.slice().sort((a, b) => String(b.submittedAt || b.date || '').localeCompare(String(a.submittedAt || a.date || '')));
  const pendingExams = user.role === 'admin'
    ? exams.filter((exam) => exam.approvalStatus === 'pending')
    : [];
  const approvedExams = user.role === 'admin'
    ? exams.filter((exam) => exam.approvalStatus === 'approved' || !exam.approvalStatus)
    : [];
  const studentExams = exams.filter((exam) => !exam.approvalStatus || exam.approvalStatus === 'approved');
  const examAvailability = (exam) => {
    const availability = getCbtExamAvailability(exam);
    if (availability === 'upcoming') {
      return {
        label: exam.startAt ? `Opens ${new Date(exam.startAt).toLocaleString()}` : `Opens ${formattedDate(exam.startDate)}`,
        canStart: false,
      };
    }
    if (availability === 'closed') {
      return { label: `Closed ${formattedDate(exam.endDate)}`, canStart: false };
    }
    return { label: 'Available now', canStart: true };
  };
  const examDateWindow = (exam) => exam.startDate || exam.endDate
    ? `${exam.startDate ? formattedDate(exam.startDate) : 'No start date'} - ${exam.endDate ? formattedDate(exam.endDate) : 'No end date'}`
    : 'No date limit';
  const examTiming = (exam) => [
    exam.assessmentType || 'Legacy CBT',
    exam.startAt ? `Starts ${new Date(exam.startAt).toLocaleString()}` : exam.startTime ? `Starts ${exam.startTime}` : 'Start time not set',
    `${Number(exam.durationMinutes) || 60} min`,
  ].join(' · ');
  const startExam = async (exam) => {
    setStartError('');
    setStartingExamId(exam.id);
    try {
      const attempt = await onStart(exam);
      setSelectedExam(exam);
      setAnswers([]);
      setAttemptExpiresAt(attempt.expiresAt);
      setTimerNow(Date.now());
      setSubmitError('');
      submitLock.current = false;
      autoSubmitTriggered.current = false;
    } catch (error) {
      setStartError(error instanceof Error ? error.message : error?.message || error?.details || error?.hint || (error?.code ? `Could not start this CBT exam. Error code: ${error.code}` : 'Could not start this CBT exam.'));
    } finally {
      setStartingExamId('');
    }
  };
  const finishExam = async (answerSnapshot = answers) => {
    if (!selectedExam || submitLock.current) return;
    submitLock.current = true;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      await onSubmit(selectedExam, answerSnapshot);
      setSelectedExam(null);
      setAnswers([]);
      setAttemptExpiresAt('');
      submitLock.current = false;
      autoSubmitTriggered.current = false;
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : error?.message || error?.details || error?.hint || (error?.code ? `Could not submit the exam. Error code: ${error.code}` : 'Could not submit the exam.'));
      submitLock.current = false;
    } finally {
      setIsSubmitting(false);
    }
  };
  useEffect(() => {
    if (!attemptExpiresAt) return undefined;
    const timerId = window.setInterval(() => setTimerNow(Date.now()), 1000);
    return () => window.clearInterval(timerId);
  }, [attemptExpiresAt]);
  useEffect(() => {
    if (!selectedExam || priorAttempt || remainingSeconds !== 0 || autoSubmitTriggered.current) return;
    autoSubmitTriggered.current = true;
    void finishExam(answers);
  }, [selectedExam, priorAttempt, remainingSeconds, answers]);
  const review = async (exam, decision) => {
    setReviewError('');
    setReviewingExamId(exam.id);
    try {
      await onReview(exam, decision);
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Could not review this CBT exam.');
    } finally {
      setReviewingExamId('');
    }
  };
  const submitExam = async (event) => {
    event.preventDefault();
    await finishExam(answers);
  };
  return <>
    <PageHeading eyebrow="ONLINE ASSESSMENTS" title="CBT exams" description={user.role === 'admin'
      ? 'Review teacher-submitted exams. Approved exams become available to their class during the selected date range.'
      : canCreate
        ? 'Submit exams to your administrator for approval. Choose when the exam opens and how long students have after starting.'
        : 'Take approved exams during their availability dates. The exam opens at its scheduled time and has a countdown once you start.'} actions={canCreate && <PrimaryButton onClick={onAdd}>Create CBT exam</PrimaryButton>} />
    {selectedExam ? <Panel title={selectedExam.title} className="table-panel">
      <div className="cbt-exam-meta"><span>{selectedExam.subject}  ·  {selectedExam.className}</span><span>{examDateWindow(selectedExam)} · {examTiming(selectedExam)}</span></div>
      {attemptExpiresAt && <div className={`cbt-exam-timer${remainingSeconds === 0 ? ' cbt-exam-timer-expired' : ''}`} role="timer" aria-live="polite">
        <span>{remainingSeconds === 0 ? 'Time is up' : 'Time remaining'}</span>
        <strong>{String(Math.floor((remainingSeconds || 0) / 60)).padStart(2, '0')}:{String((remainingSeconds || 0) % 60).padStart(2, '0')}</strong>
        {remainingSeconds === 0 && <small>Your answers are being submitted.</small>}
      </div>}
      {priorAttempt ? <div className="notice-banner"><Check size={16} />You submitted this exam and scored {priorAttempt.score}/{priorAttempt.total_questions}.</div> : <form className="cbt-question-form" onSubmit={submitExam}>
        {selectedExam.questions.map((question, questionIndex) => {
          const availableOptions = (question.options || [])
            .map((text, optionIndex) => ({ text, optionIndex }))
            .filter((option) => option.text.trim());
          return <fieldset className="cbt-question" key={`${selectedExam.id}-${questionIndex}`}>
            <legend>{questionIndex + 1}. {question.text}</legend>
            {availableOptions.length
              ? availableOptions.map(({ text, optionIndex }) => <label key={optionIndex}><input type="radio" name={`question-${questionIndex}`} checked={answers[questionIndex] === optionIndex} onChange={() => setAnswers((current) => Object.assign([], current, { [questionIndex]: optionIndex }))} disabled={isSubmitting || remainingSeconds === 0} required />{text}</label>)
              : <p className="cbt-no-options">This question has no answer choices. It will count toward the total and cannot earn a point.</p>}
          </fieldset>;
        })}
        {submitError && <div className="form-alert" role="alert">{submitError}</div>}
        <div className="modal-actions">{remainingSeconds > 0 && <button type="button" className="button-secondary" onClick={() => setSelectedExam(null)}>Back to exams</button>}<button type={remainingSeconds === 0 ? 'button' : 'submit'} className="button-primary" disabled={isSubmitting} onClick={remainingSeconds === 0 ? () => finishExam(answers) : undefined}>{isSubmitting ? 'Submitting…' : remainingSeconds === 0 ? 'Retry submission' : 'Submit answers'}<ArrowRight size={16} /></button></div>
      </form>}
    </Panel> : <>
      {user.role === 'admin' && selectedAdminExam && <Panel title={selectedAdminExam.title} className="table-panel">
        <div className="cbt-archive-details">
          <div className="cbt-archive-heading">
            <p>{selectedAdminExam.assessmentType || 'Legacy CBT'} · {selectedAdminExam.subject} · {selectedAdminExam.className} · {examDateWindow(selectedAdminExam)}</p>
            <button type="button" className="button-secondary" onClick={() => setSelectedAdminExam(null)}>Close exam details</button>
          </div>
          <p>{examTiming(selectedAdminExam)}</p>
          {selectedAdminExam.questions.map((question, questionIndex) => <article className="cbt-archive-question" key={`${selectedAdminExam.id}-${questionIndex}`}>
            <h3>{questionIndex + 1}. {question.text}</h3>
            {question.options.some((option) => option.trim())
              ? <ol type="A">{question.options.map((option, optionIndex) => option.trim() && <li key={optionIndex} className={question.correctAnswer === optionIndex ? 'cbt-archive-correct' : ''}>{option}{question.correctAnswer === optionIndex && <strong>Correct answer</strong>}</li>)}</ol>
              : <p>This question has no answer choices.</p>}
          </article>)}
        </div>
      </Panel>}
      {user.role === 'admin' && <Panel title={`Teacher submissions awaiting approval (${pendingExams.length})`} className="table-panel">
        {reviewError && <p className="form-alert" role="alert">{reviewError}</p>}
        {pendingExams.length ? <div className="table-scroll"><PeopleTable headings={['Exam', 'Type', 'Teacher', 'Class', 'Subject', 'Questions', 'Starts', 'Duration', 'Available dates', 'Submitted', 'Review']} rows={pendingExams.map((exam) => [
          exam.title,
          exam.assessmentType || 'Legacy CBT',
          exam.teacherName || 'Teacher',
          exam.className,
          exam.subject,
          exam.questions.length,
          exam.startAt ? new Date(exam.startAt).toLocaleString() : 'Not set',
          `${Number(exam.durationMinutes) || 60} min`,
          examDateWindow(exam),
          exam.submittedAt ? new Date(exam.submittedAt).toLocaleString() : 'Recently submitted',
          <div className="cbt-review-actions">
            <button type="button" className="button-primary cbt-review-approve" disabled={reviewingExamId === exam.id} onClick={() => review(exam, 'approved')}>{reviewingExamId === exam.id ? 'Saving...' : 'Approve'}</button>
            <button type="button" className="button-secondary cbt-review-reject" disabled={reviewingExamId === exam.id} onClick={() => review(exam, 'rejected')}>Reject</button>
          </div>,
        ])} /></div> : <EmptyState title="No exams awaiting approval" text="New teacher submissions will appear here. The CBT badge will show zero until a teacher submits another exam." />}
      </Panel>}
      {user.role === 'admin' && <Panel title={`Approved exams archive (${approvedExams.length})`} className="table-panel">
        {approvedExams.length
          ? <div className="table-scroll"><PeopleTable headings={['Exam', 'Type', 'Teacher', 'Class', 'Subject', 'Questions', 'Starts', 'Duration', 'Available dates', 'Approved', '']} rows={approvedExams.map((exam) => [
            exam.title,
            exam.assessmentType || 'Legacy CBT',
            exam.teacherName || 'Teacher',
            exam.className,
            exam.subject,
            exam.questions.length,
            exam.startAt ? new Date(exam.startAt).toLocaleString() : 'Not set',
            `${Number(exam.durationMinutes) || 60} min`,
            examDateWindow(exam),
            exam.reviewedAt ? new Date(exam.reviewedAt).toLocaleDateString() : 'Previously approved',
            <button type="button" className="text-link" onClick={() => setSelectedAdminExam(exam)}>View exam</button>,
          ])} /></div>
          : <EmptyState title="No approved exams yet" text="Approved exams will remain archived here for reference." />}
      </Panel>}
      {user.role === 'student' && <Panel title="Available exams" className="table-panel">{startError && <p className="form-alert" role="alert">{startError}</p>}{studentExams.length ? <div className="table-scroll"><PeopleTable headings={['Exam', 'Type', 'Subject', 'Questions', 'Available dates', 'Start time / duration', 'Status', '']} rows={studentExams.map((exam) => { const attempt = workspace.cbtAttempts.find((item) => item.exam_id === exam.id); const availability = examAvailability(exam); return [exam.title, exam.assessmentType || 'Legacy CBT', exam.subject, exam.questions.length, examDateWindow(exam), examTiming(exam), attempt ? `Submitted  ·  ${attempt.score}/${attempt.total_questions}` : availability.label, attempt || !availability.canStart ? '-' : <button type="button" className="text-link" disabled={startingExamId === exam.id} onClick={() => startExam(exam)}>{startingExamId === exam.id ? 'Starting…' : 'Start exam'}<ArrowRight size={14} /></button>]; })} /></div> : <EmptyState title="No approved CBT exams yet" text="Your teacher-submitted exams will appear here as soon as the administrator approves them." />}</Panel>}
      {canCreate && <Panel title="Your exam submissions" className="table-panel">{exams.length ? <PeopleTable headings={['Exam', 'Type', 'Class', 'Subject', 'Questions', 'Available dates', 'Start time / duration', 'Status', '']} rows={exams.map((exam) => [exam.title, exam.assessmentType || 'Legacy CBT', exam.className, exam.subject, exam.questions.length, examDateWindow(exam), examTiming(exam), exam.approvalStatus === 'approved' || !exam.approvalStatus ? 'Approved' : exam.approvalStatus === 'rejected' ? 'Rejected' : 'Awaiting admin approval', <button type="button" className="text-link" onClick={() => onEdit(exam)}>Edit exam</button>])} /> : <EmptyState title="No exam submissions yet" text="Submit an exam to your administrator for approval." />}</Panel>}
      {canViewResults && <Panel title="Exam results" className="table-panel">{workspace.cbtAttempts.length ? <PeopleTable headings={['Student', 'Exam', 'Score', 'Submitted']} rows={workspace.cbtAttempts.map((attempt) => [attempt.student_name, exams.find((exam) => exam.id === attempt.exam_id)?.title || 'Exam', `${attempt.score}/${attempt.total_questions}`, new Date(attempt.submitted_at).toLocaleString()])} /> : <EmptyState title="No submissions yet" text="Student CBT submissions will appear here for monitoring." />}</Panel>}
    </>}
  </>;
}
function SimplePeriods({ periods, empty }) { return periods.length ? <div className="period-list">{periods.map((item) => <div className="period-row" key={item.id}><span className="period-time">{item.startTime}<small>{item.endTime}</small></span><i /><span><strong>{item.subject}</strong><small>{item.teacherName || item.className}</small></span></div>)}</div> : <p className="quiet-empty">{empty}</p>; }
function AnnouncementRow({ item, workspace }) { return <div className="list-row"><span className="list-icon green"><Bell size={16} /></span><span className="list-main"><strong>{item.title}</strong><small>{audienceDescription(item, workspace)}  ·  {formattedDate(item.date)}</small></span><ArrowRight size={15} className="row-arrow" /></div>; }
function UpdatesPage({ workspace, user, onAdd, notificationStates, notificationBusy, onNotificationAction }) {
  const [actionNotifications, setActionNotifications] = useState([]);
  const [selectedFlyer, setSelectedFlyer] = useState(null);
  useEffect(() => {
    let active = true;
    listSchoolNotifications()
      .then((items) => { if (active) setActionNotifications(items); })
      .catch(() => { if (active) setActionNotifications([]); });
    return () => { active = false; };
  }, [user.uid]);
  const notifications = visibleWorkspaceItemsForUser([
    ...workspace.announcements,
    ...workspace.events.map(asEventNotification),
  ], user, workspace)
    .filter((item) => !notificationStates[item.id]?.deletedAt);
  notifications.sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')));
  const canPost = user.role === 'admin';
  return <>
    <PageHeading eyebrow="SCHOOL COMMUNICATION" title="Notifications" description="Read or remove school updates from your personal notification list." actions={canPost && <PrimaryButton onClick={() => onAdd('announcement')}>New announcement</PrimaryButton>} />
    <Panel title="School notifications">
      {(notifications.length || actionNotifications.length) ? <div className="announcement-feed">
        {actionNotifications.map((item) => <article key={item.id} className={`feed-item notification-item ${item.is_read ? 'notification-read' : ''}`}>
          <span className="feed-icon"><Bell size={18} /></span>
          <div className="notification-content">
            <div className="feed-meta"><span>{item.notification_type || 'School action'}</span><i />{formattedDate(item.created_at)}<i /><span>{item.is_read ? 'Read' : 'Unread'}</span></div>
            <h3>{item.title}</h3><p>{item.message}</p>
            {!item.is_read && <div className="notification-actions"><button className="text-link" type="button" onClick={async () => {
              await markSchoolNotificationRead(item.id);
              setActionNotifications((current) => current.map((notification) => notification.id === item.id
                ? { ...notification, is_read: true, read_at: new Date().toISOString() }
                : notification));
            }}><Check size={14} />Mark as read</button></div>}
          </div>
        </article>)}
        {notifications.map((item) => {
        const isRead = Boolean(notificationStates[item.id]?.readAt);
        return <article key={item.id} className={`feed-item notification-item ${isRead ? 'notification-read' : ''}`}>
          <span className="feed-icon"><Bell size={18} /></span>
          <div className="notification-content">
            <div className="feed-meta"><span>{item.notificationKind === 'event' ? 'Event' : audienceDescription(item, workspace)}</span><i />{formattedDate(item.date)}<i /><span>{isRead ? 'Read' : 'Unread'}</span></div>
            <h3>{item.title}</h3><p>{item.message}</p>
            {item.notificationKind === 'event' && item.flyerUrl && <button className="notification-event-flyer-link" type="button" onClick={() => setSelectedFlyer({ title: item.title, url: item.flyerUrl })} aria-label={`View ${item.title} flyer`}><img className="notification-event-flyer" src={item.flyerUrl} alt={`${item.title} event flyer`} /></button>}
            <div className="notification-actions">
              {!isRead && <button className="text-link" type="button" disabled={notificationBusy[item.id]} onClick={() => onNotificationAction(item.id, 'read')}><Check size={14} />Mark as read</button>}
              <button className="text-link delete-link" type="button" disabled={notificationBusy[item.id]} onClick={() => onNotificationAction(item.id, 'delete')}><Trash2 size={14} />Delete notification</button>
            </div>
          </div>
        </article>;
        })}</div> : <EmptyState title="No notifications" text="New school announcements and event notices will appear here." action={canPost ? 'Create announcement' : ''} onClick={() => onAdd('announcement')} />}
    </Panel>
    {selectedFlyer && <div className="modal-backdrop event-flyer-viewer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedFlyer(null); }}>
        <section className="event-flyer-viewer" role="dialog" aria-modal="true" aria-label={`${selectedFlyer.title} flyer`}>
          <header className="event-flyer-viewer-header"><h2>{selectedFlyer.title}</h2><button className="icon-button" type="button" onClick={() => setSelectedFlyer(null)} aria-label="Close event flyer"><X size={19} /></button></header>
          <img src={selectedFlyer.url} alt={`${selectedFlyer.title} event flyer`} />
        </section>
    </div>}
  </>;
}
function SchoolFeeManagement({ workspace, user, onViewReceipt, onDataLoaded }) {
  const [feeSchedules, setFeeSchedules] = useState([]);
  const [feeInvoices, setFeeInvoices] = useState([]);
  const [financeError, setFinanceError] = useState('');
  const [financeNotice, setFinanceNotice] = useState('');
  const [liveNotice, setLiveNotice] = useState('');
  const [financeBusy, setFinanceBusy] = useState(false);
  const [scheduleName, setScheduleName] = useState('');
  const [scheduleClass, setScheduleClass] = useState('');
  const [scheduleAmount, setScheduleAmount] = useState('');
  const [scheduleTerm, setScheduleTerm] = useState(workspace.profile.term || 'First term');
  const [scheduleSession, setScheduleSession] = useState(workspace.profile.session || '');
  const [invoiceParentId, setInvoiceParentId] = useState('');
  const [invoiceTerm, setInvoiceTerm] = useState(workspace.profile.term || 'First term');
  const [invoiceSession, setInvoiceSession] = useState(workspace.profile.session || '');
  const [invoiceForPayment, setInvoiceForPayment] = useState(null);
  const [offlinePaymentBusy, setOfflinePaymentBusy] = useState(false);
  const [offlinePaymentError, setOfflinePaymentError] = useState('');
  const parentAccounts = workspace.staff.filter((member) => member.role === 'parent'
    && (member.authUid || member.id)
    && String(member.status || 'Active').toLowerCase() === 'active');
  const scheduleClasses = workspace.classes.filter((item) => item.status !== 'Inactive');
  const currentSchedules = feeSchedules.filter((item) => item.session === scheduleSession && item.term === scheduleTerm);

  const reloadFinance = async () => {
    const [schedules, invoices] = await Promise.all([listSchoolFeeSchedules(), listSchoolFeeInvoices()]);
    setFeeSchedules(schedules);
    setFeeInvoices(invoices);
    onDataLoaded(schedules, invoices);
    setFinanceError('');
    return { schedules, invoices };
  };
  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    let active = true;
    let requestInFlight = false;
    let refreshQueued = false;
    const load = async () => {
      if (requestInFlight) {
        refreshQueued = true;
        return;
      }
      requestInFlight = true;
      try {
        const [schedules, invoices] = await Promise.all([listSchoolFeeSchedules(), listSchoolFeeInvoices()]);
        if (active) {
          setFeeSchedules(schedules);
          setFeeInvoices(invoices);
          onDataLoaded(schedules, invoices);
          setFinanceError('');
        }
      } catch (loadError) {
        if (active) setFinanceError(loadError instanceof Error ? loadError.message : 'Could not load fee schedules and invoices.');
      } finally {
        requestInFlight = false;
        if (active && refreshQueued) {
          refreshQueued = false;
          window.setTimeout(load, 0);
        }
      }
    };
    let unsubscribe = () => {};
    try {
      unsubscribe = subscribeToSchoolFinanceUpdates({
        schoolId: user.schoolId,
        onChange: load,
        onStatus: (status) => {
          if (status === 'SUBSCRIBED') setLiveNotice('');
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            setLiveNotice('Live fee updates are temporarily unavailable; automatic refresh is active.');
          }
        },
      });
    } catch {
      setLiveNotice('Live fee updates are unavailable; automatic refresh is active.');
    }
    load();
    const interval = window.setInterval(load, 30000);
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', load);
      unsubscribe();
    };
  }, [user.role, user.uid, user.schoolId, workspace.profile.session, workspace.profile.term]);

  const createFeeSchedule = async (event) => {
    event.preventDefault();
    setFinanceError('');
    setFinanceNotice('');
    const amount = Number(scheduleAmount);
    if (!scheduleName.trim() || !scheduleClass || !scheduleTerm.trim() || !scheduleSession.trim()
      || !Number.isFinite(amount) || amount <= 0) {
      setFinanceError('Enter a fee name, class, term, session, and amount greater than zero.');
      return;
    }
    setFinanceBusy(true);
    try {
      await createSchoolFeeSchedule({
        schoolId: user.schoolId,
        feeName: scheduleName.trim(),
        className: scheduleClass,
        session: scheduleSession.trim(),
        term: scheduleTerm.trim(),
        amount,
        createdBy: user.uid,
      });
      setScheduleName('');
      setScheduleAmount('');
      await reloadFinance();
      setFinanceNotice('Fee added to the schedule.');
    } catch (saveError) {
      setFinanceError(saveError instanceof Error ? saveError.message : 'Could not add the fee.');
    } finally {
      setFinanceBusy(false);
    }
  };

  const removeFeeSchedule = async (schedule) => {
    if (!window.confirm(`Remove ${schedule.fee_name} for ${schedule.class_name}? Existing invoices will remain unchanged.`)) return;
    setFinanceError('');
    setFinanceBusy(true);
    try {
      await deleteSchoolFeeSchedule(schedule.id);
      await reloadFinance();
      setFinanceNotice('Fee removed from the schedule. Existing invoices were not changed.');
    } catch (removeError) {
      setFinanceError(removeError instanceof Error ? removeError.message : 'Could not remove the fee.');
    } finally {
      setFinanceBusy(false);
    }
  };

  const createParentInvoice = async (event) => {
    event.preventDefault();
    setFinanceError('');
    setFinanceNotice('');
    if (!invoiceParentId || !invoiceSession.trim() || !invoiceTerm.trim()) {
      setFinanceError('Choose a parent, term, and session for the invoice.');
      return;
    }
    setFinanceBusy(true);
    try {
      const invoiceId = await generateSchoolFeeInvoice(invoiceParentId, invoiceSession.trim(), invoiceTerm.trim());
      const refreshed = await reloadFinance();
      const invoice = refreshed.invoices.find((item) => item.id === invoiceId);
      setFinanceNotice(invoice
        ? `Invoice ${invoice.invoiceNumber} is ready in the parent portal.`
        : 'The invoice is ready in the parent portal.');
    } catch (invoiceError) {
      setFinanceError(invoiceError instanceof Error ? invoiceError.message : 'Could not create the parent invoice.');
    } finally {
      setFinanceBusy(false);
    }
  };

  const recordOfflinePayment = async (amount, method) => {
    if (!invoiceForPayment) return;
    setOfflinePaymentError('');
    setOfflinePaymentBusy(true);
    try {
      const receiptNumber = await recordSchoolFeeInvoicePayment(invoiceForPayment.id, amount, method);
      await reloadFinance();
      setFinanceNotice(`Payment recorded. Receipt ${receiptNumber} generated.`);
      setInvoiceForPayment(null);
    } catch (paymentError) {
      setOfflinePaymentError(paymentError instanceof Error ? paymentError.message : 'Could not record the invoice payment.');
    } finally {
      setOfflinePaymentBusy(false);
    }
  };

  if (user.role !== 'admin') return null;
  return <>
    {financeError && <p className="form-alert" role="alert">{financeError}</p>}
    {liveNotice && <p className="quiet-empty" role="status">{liveNotice}</p>}
    {financeNotice && <div className="notice-banner" role="status">{financeNotice}<button onClick={() => setFinanceNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
    <Panel title="Create a fee schedule" className="table-panel school-fee-schedule-panel">
      <form className="settings-form" onSubmit={createFeeSchedule}>
        <div className="form-two">
          <label>Fee name<input value={scheduleName} onChange={(event) => setScheduleName(event.target.value)} placeholder="e.g. Tuition, Uniform, Textbook" maxLength="100" required /></label>
          <label>Class<select value={scheduleClass} onChange={(event) => setScheduleClass(event.target.value)} required><option value="">Select a class</option>{scheduleClasses.map((schoolClass) => <option key={schoolClass.id} value={classLabel(schoolClass)}>{classLabel(schoolClass)}</option>)}</select></label>
        </div>
        <div className="form-three">
          <label>Session<input value={scheduleSession} onChange={(event) => setScheduleSession(event.target.value)} maxLength="50" required /></label>
          <label>Term<input value={scheduleTerm} onChange={(event) => setScheduleTerm(event.target.value)} maxLength="50" required /></label>
          <label>Amount (NGN)<input type="number" min="0.01" step="0.01" value={scheduleAmount} onChange={(event) => setScheduleAmount(event.target.value)} required /></label>
        </div>
        <div className="settings-footer"><span>Each fee is applied to every linked child in the selected class.</span><button className="button-primary" type="submit" disabled={financeBusy}>{financeBusy ? 'Saving…' : 'Add fee'}</button></div>
      </form>
      <div className="school-fee-schedule-list">
        <div className="school-fee-schedule-period"><label>Show session<input value={scheduleSession} onChange={(event) => setScheduleSession(event.target.value)} /></label><label>Show term<input value={scheduleTerm} onChange={(event) => setScheduleTerm(event.target.value)} /></label></div>
        {currentSchedules.length ? currentSchedules.map((schedule) => <div className="list-row" key={schedule.id}><span className="list-icon blue"><Coins size={16} /></span><span className="list-main"><strong>{schedule.fee_name} · {schedule.class_name}</strong><small>{schedule.term} · {schedule.session}</small></span><strong>{money(schedule.amount, 'NGN')}</strong><button className="text-link delete-link" type="button" disabled={financeBusy} onClick={() => removeFeeSchedule(schedule)} aria-label={`Remove ${schedule.fee_name} fee`}><Trash2 size={15} /></button></div>) : <p className="quiet-empty">No fees are set for this term and session.</p>}
      </div>
    </Panel>
    <Panel title="Create a parent invoice" className="table-panel school-fee-invoice-create">
      <form className="settings-form" onSubmit={createParentInvoice}>
        <label>Parent / guardian<select value={invoiceParentId} onChange={(event) => setInvoiceParentId(event.target.value)} required><option value="">Select a parent</option>{parentAccounts.map((parent) => <option key={parent.authUid || parent.id} value={parent.authUid || parent.id}>{parent.name} · {parent.studentAdmissionNumbers?.length || (parent.studentAdmissionNumber ? 1 : 0)} linked child(ren)</option>)}</select></label>
        <div className="form-two"><label>Session<input value={invoiceSession} onChange={(event) => setInvoiceSession(event.target.value)} maxLength="50" required /></label><label>Term<input value={invoiceTerm} onChange={(event) => setInvoiceTerm(event.target.value)} maxLength="50" required /></label></div>
        <div className="settings-footer"><span>Add fee schedules matching each linked child’s class, term, and session before creating the invoice.</span><button className="button-primary" type="submit" disabled={financeBusy}>{financeBusy ? 'Creating…' : 'Create invoice'}</button></div>
      </form>
    </Panel>
    <Panel title="School fee invoices" className="table-panel school-fee-invoices-panel">
      {feeInvoices.length ? <div className="school-fee-invoice-list">{feeInvoices.map((invoice) => <article className="school-fee-invoice-row" key={invoice.id}>
        <header><span><strong>{invoice.parentName} · {invoice.invoiceNumber}</strong><small>{invoice.term} · {invoice.session}</small></span><span className={`status-tag ${invoice.status === 'paid' ? 'status-active' : invoice.status === 'partial' ? 'status-info' : 'status-warning'}`}>{invoice.status}</span></header>
        <div className="school-fee-invoice-summary"><span>Total <strong>{money(invoice.totalAmount, invoice.currency)}</strong></span><span>Paid <strong>{money(invoice.paidAmount, invoice.currency)}</strong></span><span>Balance <strong>{money(invoice.balance, invoice.currency)}</strong></span></div>
        <div className="school-fee-invoice-items">{invoice.items.map((item) => <span key={item.id}>{item.studentName} · {item.className} · {item.feeName}: {money(item.amount, invoice.currency)}</span>)}</div>
        {invoice.pendingPayment && <p className="quiet-empty">A parent checkout is in progress for {money(invoice.pendingPayment.principalAmount, invoice.currency)}.</p>}
        {invoice.payments.length > 0 && <div className="admin-payment-receipts">{invoice.payments.map((payment) => <div className="list-row" key={payment.id}><span className="list-icon green"><Coins size={16} /></span><span className="list-main"><strong>{payment.receiptNumber} · {money(payment.amount, payment.currency)}</strong><small>{payment.method} · {formattedDate(payment.date)}</small></span><button className="text-link" type="button" onClick={() => onViewReceipt(payment)}>Receipt</button></div>)}</div>}
        {Number(invoice.balance) > 0 && <button className="button-secondary" type="button" onClick={() => { setOfflinePaymentError(''); setInvoiceForPayment(invoice); }}>Record offline payment</button>}
      </article>)}</div> : <p className="quiet-empty">No parent invoices have been created yet.</p>}
    </Panel>
    {invoiceForPayment && <InvoiceOfflinePaymentDialog invoice={invoiceForPayment} busy={offlinePaymentBusy} error={offlinePaymentError} onClose={() => setInvoiceForPayment(null)} onSave={recordOfflinePayment} />}
  </>;
}

function InvoiceOfflinePaymentDialog({ invoice, busy, error, onClose, onSave }) {
  const [amount, setAmount] = useState(String(invoice.balance));
  const [method, setMethod] = useState('Cash');
  const submit = (event) => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || value > Number(invoice.balance)) return;
    onSave(value, method);
  };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="modal-card invoice-payment-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-payment-title">
      <header className="modal-header"><div><span className="eyebrow">SCHOOL INVOICE</span><h2 id="invoice-payment-title">Record offline payment</h2></div><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Close payment dialog"><X size={19} /></button></header>
      <form className="modal-form" onSubmit={submit}>
        <p>{invoice.parentName} · {invoice.invoiceNumber}<br />Remaining balance: {money(invoice.balance, invoice.currency)}</p>
        <label>Amount received<input type="number" min="0.01" max={invoice.balance} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
        <label>Payment method<select value={method} onChange={(event) => setMethod(event.target.value)}><option>Cash</option><option>Bank transfer</option><option>POS</option></select></label>
        <small>Offline payments credit the amount entered in full.</small>
        {error && <p className="form-alert" role="alert">{error}</p>}
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</button></div>
      </form>
    </section>
  </div>;
}

function SchoolPaystackSetup({ workspace, user }) {
  const [account, setAccount] = useState(null);
  const [banks, setBanks] = useState([]);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [verifiedAccount, setVerifiedAccount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [liveNotice, setLiveNotice] = useState('');

  useEffect(() => {
    if (!isUuid(user.schoolId)) {
      setError('Paystack setup requires an active online school account.');
      setLoading(false);
      return undefined;
    }
    let active = true;
    let requestInFlight = false;
    let refreshQueued = false;
    let banksRequested = false;
    const load = async () => {
      if (requestInFlight) {
        refreshQueued = true;
        return;
      }
      requestInFlight = true;
      try {
        const savedAccount = await getSchoolPaystackAccount(user.schoolId);
        if (!active) return;
        setAccount(savedAccount);
        setError('');
        if (savedAccount?.status !== 'active' && !banksRequested) {
          banksRequested = true;
          try {
            setBanks(await listSchoolPaystackBanks());
          } catch (bankError) {
            banksRequested = false;
            if (active) setError(bankError instanceof Error ? bankError.message : 'Could not load Nigerian banks.');
          }
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load the school Paystack account.');
      } finally {
        requestInFlight = false;
        if (active) setLoading(false);
        if (active && refreshQueued) {
          refreshQueued = false;
          window.setTimeout(load, 0);
        }
      }
    };
    const unsubscribe = subscribeToSchoolPaystackAccount(user.schoolId, load, (status) => {
      if (status === 'SUBSCRIBED') setLiveNotice('');
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setLiveNotice('Live account updates are temporarily unavailable; automatic refresh is active.');
      }
    });
    load();
    const interval = window.setInterval(load, 30000);
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', load);
      unsubscribe();
    };
  }, [user.schoolId]);

  const submitSetup = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!bankCode || !/^\d{10}$/.test(accountNumber)) {
      setError('Select a bank and enter its 10-digit account number.');
      return;
    }
    setBusy(verifiedAccount ? 'create' : 'verify');
    try {
      if (!verifiedAccount || verifiedAccount.bankCode !== bankCode || verifiedAccount.accountNumber !== accountNumber) {
        const result = await verifySchoolPaystackBankAccount(bankCode, accountNumber);
        setVerifiedAccount({ ...result, bankCode, accountNumber });
        setNotice(`Account verified: ${result.accountName} · ${result.bankName}.`);
        return;
      }
      const result = await createSchoolPaystackSubaccount(bankCode, accountNumber);
      setAccount(await getSchoolPaystackAccount(user.schoolId));
      setAccountNumber('');
      setVerifiedAccount(null);
      setNotice(result.alreadyConfigured
        ? 'A Paystack subaccount is already connected to this school.'
        : 'The school Paystack subaccount was created and connected.');
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : 'Could not set up the school Paystack account.');
    } finally {
      setBusy('');
    }
  };

  const resetVerification = (change) => {
    setVerifiedAccount(null);
    setNotice('');
    change();
  };

  return <Panel title="School payout account" className="table-panel school-paystack-setup">
    {loading ? <p className="quiet-empty">Checking Paystack account…</p>
      : account?.status === 'active' ? <div className="school-paystack-connected">
        <span className="status-tag status-active">Connected</span>
        <p><strong>{account.account_name || workspace.profile.schoolName}</strong>
          {account.settlement_bank_name && <> · {account.settlement_bank_name}</>}
          {account.account_number_last4 && <> · account ending {account.account_number_last4}</>}</p>
        <small>Subaccount code: {account.subaccount_code}</small>
      </div>
        : account?.status === 'creating' ? <p className="quiet-empty" role="status">Paystack subaccount setup is pending. Do not retry yet; contact support if the status does not update, to avoid creating a duplicate payout account.</p>
          : <form className="settings-form" onSubmit={submitSetup}>
            <p className="quiet-empty">Enter the school’s settlement account. Edu-Meet verifies it with Paystack and creates the school subaccount automatically. The full account number is not stored in Edu-Meet.</p>
            <div className="form-two">
              <label>Settlement bank<select value={bankCode} onChange={(event) => resetVerification(() => setBankCode(event.target.value))} required>
                <option value="">Select a bank</option>
                {banks.slice().sort((first, second) => first.name.localeCompare(second.name)).map((bank) => <option value={bank.code} key={bank.code}>{bank.name}</option>)}
              </select></label>
              <label>Account number<input type="text" inputMode="numeric" autoComplete="off" maxLength="10" pattern="[0-9]{10}" value={accountNumber} onChange={(event) => resetVerification(() => setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 10)))} placeholder="10-digit account number" required /></label>
            </div>
            {verifiedAccount && <p className="notice-banner" role="status">Verified account holder: <strong>{verifiedAccount.accountName}</strong> at {verifiedAccount.bankName}.</p>}
            {notice && <p className="notice-banner" role="status">{notice}</p>}
            <div className="settings-footer">
              <span>Subaccount creation is handled securely by the payment service.</span>
              <button className="button-primary" type="submit" disabled={busy || !banks.length}>
                {busy === 'verify' ? 'Verifying account…' : busy === 'create' ? 'Creating subaccount…' : verifiedAccount ? 'Create subaccount' : 'Verify bank account'}
              </button>
            </div>
            {account?.status === 'failed' && <p className="quiet-empty">The previous setup attempt failed. Check the bank details and try again.</p>}
          </form>}
    {error && <p className="form-alert" role="alert">{error}</p>}
    {liveNotice && <p className="quiet-empty" role="status">{liveNotice}</p>}
  </Panel>;
}

function FinancePage({ workspace, user, onAdd, onSavePricing, onViewReceipt }) {
  const [pricingError, setPricingError] = useState('');
  const [pricingBusy, setPricingBusy] = useState(false);
  const month = todayKey().slice(0, 7);
  const allPayments = workspace.payments;
  const payments = allPayments.filter((item) => item.date?.startsWith(month));
  const total = payments.reduce((sum, item) => sum + Number(item.principalAmount ?? item.amount ?? 0), 0);
  const savePricing = async (event) => {
    event.preventDefault();
    setPricingError('');
    setPricingBusy(true);
    const form = new FormData(event.currentTarget);
    const idCardPrice = Number(form.get('idCardPrice'));
    const resultAccessPrice = Number(form.get('resultAccessPrice'));
    if (![idCardPrice, resultAccessPrice].every((price) => Number.isFinite(price) && price >= 0)) {
      setPricingError('Enter valid prices of zero or more.');
      setPricingBusy(false);
      return;
    }
    try {
      await onSavePricing({ idCardPrice, resultAccessPrice });
    } catch (error) {
      setPricingError(error instanceof Error ? error.message : 'Could not save student access prices.');
    } finally {
      setPricingBusy(false);
    }
  };
  return <>
    <PageHeading eyebrow="SCHOOL OPERATIONS" title="Finance" description="Review recorded payments and keep fee activity organized." actions={<PrimaryButton onClick={() => onAdd('payment')}>Record payment</PrimaryButton>} />
    {allPayments.some((payment) => payment.receiptNumber) && <Panel title="Payment receipts" className="table-panel"><div className="admin-payment-receipts">{allPayments.filter((payment) => payment.receiptNumber).slice().sort((first, second) => String(second.date || '').localeCompare(String(first.date || ''))).map((payment) => <div className="list-row" key={payment.id}><span className="list-icon green"><Coins size={16} /></span><span className="list-main"><strong>{payment.receiptNumber} · {payment.parentName || payment.payerName}</strong><small>{payment.studentName || 'Parent account'} · {payment.category} · {formattedDate(payment.date)} · {money(payment.amount, payment.currency || workspace.profile.currency)}</small></span><button className="text-link" type="button" onClick={() => onViewReceipt(payment)}>View / print</button></div>)}</div></Panel>}
    <div className="metric-grid compact-metrics"><MetricCard label="Collected this month" value={money(total, workspace.profile.currency)} note={`${payments.length} recorded payments`} icon={Coins} tone="green" /><MetricCard label="Students" value={workspace.students.length} note="In your school register" icon={Users} tone="amber" /></div>
    {user.role === 'admin' && <SchoolPaystackSetup workspace={workspace} user={user} />}
    {user.role === 'admin' && <>
      <Panel title="Student access pricing" className="table-panel student-access-pricing"><form className="settings-form" onSubmit={savePricing}><div className="form-two"><label>School ID-card fee (NGN)<input name="idCardPrice" type="number" min="0" step="0.01" defaultValue={workspace.profile.idCardPrice ?? 0} required /></label><label>School fee per result (NGN)<input name="resultAccessPrice" type="number" min="0" step="0.01" defaultValue={workspace.profile.resultAccessPrice ?? 0} required /></label></div>{pricingError && <p className="form-alert" role="alert">{pricingError}</p>}<div className="settings-footer"><span>Set a school fee of zero to collect no school portion.</span><button className="button-primary" type="submit" disabled={pricingBusy}>{pricingBusy ? 'Saving…' : 'Save access prices'}</button></div></form></Panel>
    </>}
    <Panel title="Recent payments" className="table-panel">{allPayments.length ? <PeopleTable headings={['Payer', 'Fee category', 'Date', 'Amount', 'Status']} rows={allPayments.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map((item) => [item.payerName, item.category, formattedDate(item.date), money(item.amount, item.currency || workspace.profile.currency), <span className="status-tag status-active">Recorded</span>])} /> : <EmptyState title="No payments recorded" text="Record a payment to start tracking fees collected by your school." action="Record payment" onClick={() => onAdd('payment')} />}</Panel>
  </>;
}
function ReportsPage({ workspace }) { const records = workspace.attendance.filter((item) => item.kind !== 'staff' && item.kind !== 'classroom' && item.date.startsWith(todayKey().slice(0, 7))); const present = records.filter((item) => ['Present', 'Late'].includes(item.status)).length; const percent = records.length ? Math.round((present / records.length) * 100) : 0; const paid = workspace.payments.reduce((sum, item) => sum + Number(item.amount || 0), 0); return <><PageHeading eyebrow="SCHOOL INSIGHTS" title="Reports" description="A clear view of school activity recorded in this workspace." actions={<span className="live-pill"><i /> LIVE SUMMARY</span>} /><div className="report-grid"><Panel title="Attendance summary" className="report-panel"><div className="report-highlight"><span className="chart-kicker">THIS MONTH</span><strong>{records.length ? `${percent}%` : '"'}</strong><small>{records.length ? `${present} present or late records out of ${records.length}` : 'Attendance data will appear once recorded.'}</small></div><div className="bar-list"><div><span>Present / late</span><div><i style={{ width: `${percent}%` }} /></div><strong>{present}</strong></div><div><span>Absent</span><div><i className="bar-red" style={{ width: `${records.length ? 100 - percent : 0}%` }} /></div><strong>{records.filter((item) => item.status === 'Absent').length}</strong></div></div></Panel><Panel title="School register" className="report-panel"><div className="report-stat-list"><div><span><GraduationCap size={17} /> Students</span><strong>{workspace.students.length}</strong></div><div><span><Users size={17} /> Staff</span><strong>{workspace.staff.length}</strong></div><div><span><BookOpen size={17} /> Classes</span><strong>{workspace.classes.length}</strong></div><div><span><Coins size={17} /> Fees collected</span><strong>{money(paid, workspace.profile.currency)}</strong></div></div></Panel></div></>; }
function SettingsPage({ workspace, onSubmit, user }) {
  const [logoDataUri, setLogoDataUri] = useState(workspace.profile.logoDataUri || '');
  const [logoError, setLogoError] = useState('');
  const [adminSignatureFile, setAdminSignatureFile] = useState(null);
  const [adminSignaturePreview, setAdminSignaturePreview] = useState(workspace.profile.adminSignatureUrl || '');
  const [signatureProcessing, setSignatureProcessing] = useState(false);
  const [signatureError, setSignatureError] = useState(workspace.profile.adminSignatureUnavailable
    ? ADMIN_SIGNATURE_SCHEMA_MESSAGE
    : '');
  const [schoolCode, setSchoolCode] = useState(workspace.profile.schoolCode || '');
  const handleLogoChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setLogoError('Choose an image file for your school logo.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setLogoError('Choose an image smaller than 10 MB.');
      return;
    }
    setLogoError('');
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      setLogoDataUri(canvas.toDataURL('image/jpeg', 0.82));
      URL.revokeObjectURL(objectUrl);
    };
    image.onerror = () => {
      setLogoError('This image could not be opened. Choose another file.');
      URL.revokeObjectURL(objectUrl);
    };
    image.src = objectUrl;
  };
  const handleAdminSignatureChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    setAdminSignatureFile(null);
    if (workspace.profile.adminSignatureUnavailable) {
      setSignatureError(ADMIN_SIGNATURE_SCHEMA_MESSAGE);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setSignatureError('Choose a JPEG, PNG, or WebP signature image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSignatureError('Choose a signature image smaller than 5 MB.');
      return;
    }
    setSignatureProcessing(true);
    try {
      const processedFile = await removeSignatureBackground(file);
      if (processedFile.size > 5 * 1024 * 1024) {
        throw new Error('The processed signature image exceeds 5 MB. Choose a smaller image.');
      }
      const preview = await readFileAsDataUrl(processedFile);
      setAdminSignatureFile(processedFile);
      setAdminSignaturePreview(preview);
      setSignatureError('');
    } catch (error) {
      setSignatureError(error instanceof Error ? error.message : 'Could not process this signature image.');
    } finally {
      setSignatureProcessing(false);
    }
  };
  const publicPageUrl = `${window.location.origin}/?school_code=${encodeURIComponent(schoolCode)}`;
  return <><PageHeading eyebrow="SCHOOL WORKSPACE" title="Settings" description="Manage your school profile and academic session." /><div className="settings-layout"><Panel title="School profile" className="settings-panel"><form className="settings-form" onSubmit={(event) => onSubmit(event, logoDataUri, adminSignatureFile)}><div className="logo-upload-row"><span className="logo-preview">{logoDataUri ? <img src={logoDataUri} alt="School logo preview" /> : <span>{workspace.profile.schoolName?.charAt(0).toUpperCase() || 'S'}</span>}</span><div className="logo-upload-controls"><strong>School logo</strong><small>Upload a square image, up to 10 MB.</small><label className="logo-upload-button">Choose image<input type="file" accept="image/*" onChange={handleLogoChange} /></label>{logoDataUri && <button className="logo-remove-button" type="button" onClick={() => { setLogoDataUri(''); setLogoError(''); }}>Remove logo</button>}</div></div>{logoError && <p className="logo-upload-error" role="alert">{logoError}</p>}{user.role === 'admin' && <div className="logo-upload-row admin-signature-upload"><span className="admin-signature-preview">{adminSignaturePreview ? <img src={adminSignaturePreview} alt="Administrator signature preview" /> : <span>Signature</span>}</span><div className="logo-upload-controls"><strong>ID-card administrator signature</strong><small>Upload a signature image up to 5 MB; white background is removed automatically.</small><label className="logo-upload-button">Choose signature<input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAdminSignatureChange} disabled={signatureProcessing} /></label></div></div>}{signatureError && <p className="logo-upload-error" role="alert">{signatureError}</p>}{signatureProcessing && <p className="quiet-empty" role="status">Removing signature background…</p>}<label>School name<input name="schoolName" defaultValue={workspace.profile.schoolName} placeholder="Enter your school name" required /></label><label>School code<input name="schoolCode" value={schoolCode} onChange={(event) => setSchoolCode(event.target.value.toUpperCase())} placeholder="EJS/2000/0001" pattern="[A-Za-z0-9]{2,8}/[0-9]{4}/[0-9]{4}" required /></label><p className="school-public-link">Public school page: <a href={publicPageUrl}>{publicPageUrl}</a></p><div className="form-two"><label>Phone number<input name="phone" defaultValue={workspace.profile.phone} placeholder="School phone number" /></label><label>Currency<select name="currency" defaultValue={workspace.profile.currency || 'NGN'}><option value="NGN">NGN  ·  Nigerian naira</option><option value="USD">USD  ·  US dollar</option><option value="GBP">GBP  ·  British pound</option><option value="GHS">GHS  ·  Ghanaian cedi</option><option value="KES">KES  ·  Kenyan shilling</option></select></label></div><label>School address<input name="address" defaultValue={workspace.profile.address} placeholder="School address" /></label><div className="form-two"><label>Academic session<input name="session" defaultValue={workspace.profile.session} placeholder="2026/2027" /></label><label>Current term<select name="term" defaultValue={workspace.profile.term || 'First term'}><option>First term</option><option>Second term</option><option>Third term</option></select></label></div>{user.role === 'admin' && <fieldset className="report-design-settings"><legend>Report card design</legend><p>Choose the layout and school colors used on student and parent report cards.</p><div className="form-two"><label>Report card template<select name="reportCardTemplate" defaultValue={workspace.profile.reportCardTemplate || 'academic-blue'}><option value="academic-blue">Academic blue</option><option value="modern">Modern</option><option value="classic">Classic</option></select></label><label>Accent color<input name="reportCardAccent" type="color" defaultValue={workspace.profile.reportCardAccent || '#0752A0'} /></label></div><label>School motto<input name="reportCardMotto" maxLength="120" defaultValue={workspace.profile.reportCardMotto || ''} placeholder="Learning today, leading tomorrow" /></label></fieldset>}<div className="settings-footer"><span>Signed in as {user.role === 'student' ? 'Student account' : user.email || readableRole(user.role)}</span><button className="button-primary" type="submit" disabled={signatureProcessing}>{signatureProcessing ? 'Processing signature…' : 'Save school profile'}</button></div></form></Panel><aside className="settings-aside"><span className="aside-shield"><Shield size={19} /></span><strong>Workspace data</strong><p>Share your public school page to introduce your school. Only public profile details appear there.</p></aside></div></>;
}
function SchoolGallerySettings({ user }) {
  const [photos, setPhotos] = useState([]);
  const [category, setCategory] = useState(SCHOOL_GALLERY_CATEGORIES[0]);
  const [caption, setCaption] = useState('');
  const [galleryError, setGalleryError] = useState('');
  const [galleryBusy, setGalleryBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (user.role !== 'admin') return () => { active = false; };
    listSchoolGalleryPhotos(user.schoolId)
      .then((items) => { if (active) setPhotos(items); })
      .catch((error) => { if (active) setGalleryError(error instanceof Error ? error.message : 'Could not load school gallery photos.'); });
    return () => { active = false; };
  }, [user.role, user.schoolId]);

  if (user.role !== 'admin') return null;

  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setGalleryError('');
    setGalleryBusy(true);
    try {
      const photo = await uploadSchoolGalleryPhoto(user.schoolId, file, category, caption);
      setPhotos((current) => [photo, ...current]);
      setCaption('');
    } catch (error) {
      setGalleryError(error instanceof Error ? error.message : 'Could not upload this photo.');
    } finally {
      setGalleryBusy(false);
    }
  };

  const removePhoto = async (photo) => {
    setGalleryError('');
    setGalleryBusy(true);
    try {
      await deleteSchoolGalleryPhoto(photo);
      setPhotos((current) => current.filter((item) => item.id !== photo.id));
    } catch (error) {
      setGalleryError(error instanceof Error ? error.message : 'Could not remove this photo.');
    } finally {
      setGalleryBusy(false);
    }
  };

  return <Panel title="Public school gallery" className="table-panel school-gallery-settings">
    <p className="panel-description">Upload school photos and categorize them for the public school page. Images must be JPEG, PNG, or WebP and under 10 MB.</p>
    <div className="school-gallery-upload">
      <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>{SCHOOL_GALLERY_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Caption (optional)<input value={caption} onChange={(event) => setCaption(event.target.value)} maxLength="160" placeholder="Add a short photo caption" /></label>
      <label className={`logo-upload-button ${galleryBusy ? 'upload-disabled' : ''}`}>{galleryBusy ? 'Uploading…' : 'Choose and upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={galleryBusy} /></label>
    </div>
    {galleryError && <p className="form-alert" role="alert">{galleryError}</p>}
    {photos.length ? <div className="school-gallery-admin-grid">{photos.map((photo) => <article key={photo.id}><img src={photo.publicUrl} alt={photo.caption || photo.category} /><div><strong>{photo.category}</strong>{photo.caption && <small>{photo.caption}</small>}<button className="text-link delete-link" type="button" onClick={() => removePhoto(photo)} disabled={galleryBusy}><Trash2 size={14} />Remove</button></div></article>)}</div> : <p className="quiet-empty">No public school photos uploaded yet.</p>}
  </Panel>;
}
function StudentParentSettingsPage({ user, workspace, onUpdate, onChangePassword, onWorkspaceUpdated }) {
  const [selectedChildId, setSelectedChildId] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [avatarDataUri, setAvatarDataUri] = useState(user.avatarUrl || '');

  const ownStudent = user.role === 'student'
    ? workspace.students.find((item) => item.authUid === user.uid || item.admissionNumber === user.admissionNumber)
    : null;
  const childOptions = user.role === 'parent'
    ? workspace.students
    : [];
  const selectedChild = childOptions.find((item) => item.id === selectedChildId) || childOptions[0];

  useEffect(() => {
    if (user.role === 'parent' && childOptions.length && !selectedChildId) {
      setSelectedChildId(childOptions[0].id);
    }
  }, [user.role, childOptions, selectedChildId]);

  const selectAvatar = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setError('');
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG, or WebP profile photo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Choose a profile photo smaller than 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAvatarDataUri(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      if (user.role === 'student') {
        const student = ownStudent;
        await onUpdate({
          authUid: user.uid,
          memberId: student?.id || user.id,
          role: 'student',
          admissionNumber: student?.admissionNumber || user.admissionNumber,
          name: String(form.get('name') || '').trim(),
          phone: String(form.get('phone') || '').trim(),
          gender: String(form.get('gender') || ''),
          dateOfBirth: String(form.get('dateOfBirth') || ''),
          stateOfOrigin: String(form.get('stateOfOrigin') || ''),
          className: String(form.get('className') || ''),
          subjects: form.getAll('subjects').map(String),
          parentName: String(form.get('parentName') || ''),
          parentPhone: String(form.get('parentPhone') || ''),
          avatarUrl: avatarDataUri,
        });
      } else {
        await onUpdate({
          authUid: user.uid,
          memberId: user.id,
          role: 'parent',
          name: String(form.get('name') || '').trim(),
          phone: String(form.get('phone') || '').trim(),
          linkedStudentAdmissionNumbers: user.linkedStudentAdmissionNumbers || [],
        });
        if (selectedChild) {
          await onUpdate({
            authUid: selectedChild.authUid,
            memberId: selectedChild.id,
            role: 'student',
            admissionNumber: selectedChild.admissionNumber,
            name: String(form.get('childName') || '').trim(),
            phone: '',
            gender: String(form.get('childGender') || ''),
            dateOfBirth: String(form.get('childDateOfBirth') || ''),
            stateOfOrigin: String(form.get('childStateOfOrigin') || ''),
            className: selectedChild.className || '',
            subjects: selectedChild.subjects || [],
            parentName: String(form.get('name') || '').trim(),
            parentPhone: String(form.get('phone') || '').trim(),
            avatarUrl: avatarDataUri,
          });
        }
      }
      setNotice('Profile updated successfully.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') || '');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== String(form.get('confirmPassword') || '')) {
      setError('Passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      await onChangePassword(password);
      event.currentTarget.reset();
      setNotice('Password changed successfully.');
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'Could not change password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  return <><PageHeading eyebrow="ACCOUNT SETTINGS" title="Profile settings" description="Update your profile and linked child information." />
    <div className="settings-layout teacher-settings-layout">
      <Panel title={user.role === 'student' ? 'My student profile' : 'My parent profile'} className="settings-panel">
        <form className="settings-form" onSubmit={saveProfile}>
          <label>Profile photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectAvatar} /></label>
          {avatarDataUri && <img className="member-profile-preview" src={avatarDataUri} alt="" />}
          <label>Full name<input name="name" defaultValue={user.name || ''} required /></label>
          {user.role === 'parent' && <label>Phone number<input name="phone" defaultValue={user.phone || ''} required /></label>}
          {user.role === 'student' && <>
            <label>Phone number<input name="phone" defaultValue={user.phone || ''} /></label>
            <label>Gender<select name="gender" defaultValue={ownStudent?.gender || user.gender || ''} required><option value="">Select gender</option><option>Male</option><option>Female</option></select></label>
            <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={ownStudent?.dateOfBirth || user.dateOfBirth || ''} required /></label>
            <label>State of origin<input name="stateOfOrigin" defaultValue={ownStudent?.stateOfOrigin || user.stateOfOrigin || ''} required /></label>
            <label>Class<select name="className" defaultValue={ownStudent?.className || user.className || ''}><option value="">Select class</option>{workspace.classes.map((item) => <option key={item.id} value={classLabel(item)}>{classLabel(item)}</option>)}</select></label>
            <fieldset className="class-checkbox-field"><legend>Subjects</legend>{[...new Set([...COMMON_SUBJECTS, ...workspace.classTimetable.map((item) => item.subject)])].sort().map((subject) => <label key={subject}><input type="checkbox" name="subjects" value={subject} defaultChecked={(ownStudent?.subjects || []).includes(subject)} />{subject}</label>)}</fieldset>
            <label>Parent / guardian name<input name="parentName" defaultValue={ownStudent?.parentName || ''} required /></label>
            <label>Parent / guardian phone<input name="parentPhone" defaultValue={ownStudent?.parentPhone || ''} required /></label>
          </>}
          {user.role === 'parent' && <>
            {childOptions.length > 1 && <label>Child<select value={selectedChildId} onChange={(event) => setSelectedChildId(event.target.value)}>{childOptions.map((child) => <option key={child.id} value={child.id}>{child.name}</option>)}</select></label>}
            {selectedChild && <>
              <label>Child's name<input name="childName" defaultValue={selectedChild.name || ''} required /></label>
              <label>Gender<select name="childGender" defaultValue={selectedChild.gender || ''} required><option value="">Select gender</option><option>Male</option><option>Female</option></select></label>
              <label>Date of birth<input name="childDateOfBirth" type="date" defaultValue={selectedChild.dateOfBirth || ''} required /></label>
              <label>State of origin<input name="childStateOfOrigin" defaultValue={selectedChild.stateOfOrigin || ''} required /></label>
            </>}
          </>}
          {error && <p className="form-alert" role="alert">{error}</p>}
          {notice && <div className="notice-banner"><Check size={16} />{notice}</div>}
          <div className="settings-footer"><span>Account profile</span><button className="button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
        </form>
      </Panel>
      <Panel title="Change password" className="settings-panel"><form className="settings-form" onSubmit={changePassword}><PasswordInput label="New password" name="password" minLength="8" required /><PasswordInput label="Confirm password" name="confirmPassword" minLength="8" required /><div className="settings-footer"><span>Use at least 8 characters.</span><button className="button-primary" type="submit" disabled={passwordBusy}>{passwordBusy ? 'Updating…' : 'Change password'}</button></div></form></Panel>
    </div>
  </>;
}

function TeacherSettingsPage({ user, onSaveProfile, onChangePassword }) {
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [signatureProcessing, setSignatureProcessing] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(user.avatarUrl || '');
  const [signatureFile, setSignatureFile] = useState(null);
  const [signaturePreview, setSignaturePreview] = useState(user.teacherSignatureUrl || '');
  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreview(user.avatarUrl || '');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(avatarFile);
    setAvatarPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [avatarFile, user.avatarUrl]);
  useEffect(() => {
    if (!signatureFile) {
      setSignaturePreview(user.teacherSignatureUrl || '');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(signatureFile);
    setSignaturePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [signatureFile, user.teacherSignatureUrl]);
  const selectAvatar = (event) => {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    setProfileError('');
    setAvatarFile(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileError('Choose a JPEG, PNG, or WebP profile picture.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProfileError('Choose a profile picture smaller than 5 MB.');
      return;
    }
    setAvatarFile(file);
  };
  const selectSignature = async (event) => {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    setProfileError('');
    setSignatureFile(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileError('Choose a JPEG, PNG, or WebP teacher signature.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProfileError('Choose a teacher signature smaller than 5 MB.');
      return;
    }
    setSignatureProcessing(true);
    try {
      const processedFile = await removeSignatureBackground(file);
      if (processedFile.size > 5 * 1024 * 1024) {
        throw new Error('The processed signature image exceeds 5 MB. Choose a smaller image.');
      }
      setSignatureFile(processedFile);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Could not process this signature image.');
    } finally {
      setSignatureProcessing(false);
    }
  };
  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileError('');
    setProfileBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await onSaveProfile({ name: String(form.get('name') || '').trim(), phone: String(form.get('phone') || '').trim(), avatarFile, signatureFile });
      setAvatarFile(null);
      setSignatureFile(null);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Could not update your profile.');
    } finally {
      setProfileBusy(false);
    }
  };
  const changePassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const password = String(form.get('password') || '');
    if (password.length < 8) {
      setPasswordError('Your password must be at least 8 characters.');
      return;
    }
    if (password !== String(form.get('confirmPassword') || '')) {
      setPasswordError('The passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      await onChangePassword(password);
      formElement.reset();
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Could not change your password.');
    } finally {
      setPasswordBusy(false);
    }
  };
  return <><PageHeading eyebrow="TEACHER ACCOUNT" title="Profile settings" description="Update your profile information, profile picture, signature, and sign-in password." /><div className="settings-layout teacher-settings-layout"><Panel title="Profile" className="settings-panel"><form className="settings-form" onSubmit={saveProfile}><div className="teacher-avatar-editor"><span className="teacher-avatar-preview">{avatarPreview ? <img src={avatarPreview} alt="Teacher profile preview" /> : user.name?.slice(0, 1) || 'T'}</span><div><strong>Profile picture</strong><small>JPEG, PNG, or WebP; maximum 5 MB.</small><label className="logo-upload-button">Choose photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectAvatar} /></label></div></div><div className="teacher-signature-editor"><span className="teacher-signature-preview">{signaturePreview ? <img src={signaturePreview} alt="Teacher signature preview" /> : <span>Signature</span>}</span><div><strong>Report card signature</strong><small>JPEG, PNG, or WebP; white background removed automatically. Maximum 5 MB.</small><label className="logo-upload-button">Choose signature<input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectSignature} disabled={signatureProcessing} /></label></div></div><label>Full name<input name="name" defaultValue={user.name} required /></label><label>Email address<input value={user.email} readOnly /></label><label>Phone number<input name="phone" defaultValue={user.phone || ''} /></label>{profileError && <p className="form-alert" role="alert">{profileError}</p>}{signatureProcessing && <p className="quiet-empty" role="status">Removing signature background…</p>}<div className="settings-footer"><span>Teacher account</span><button className="button-primary" type="submit" disabled={profileBusy || signatureProcessing}>{profileBusy ? 'Saving…' : 'Save profile'}</button></div></form></Panel><Panel title="Change password" className="settings-panel"><form className="settings-form" onSubmit={changePassword}><PasswordInput label="New password" name="password" minLength="8" autoComplete="new-password" required /><PasswordInput label="Confirm new password" name="confirmPassword" minLength="8" autoComplete="new-password" required />{passwordError && <p className="form-alert" role="alert">{passwordError}</p>}<div className="settings-footer"><span>Use at least 8 characters.</span><button className="button-primary" type="submit" disabled={passwordBusy}>{passwordBusy ? 'Updating…' : 'Change password'}</button></div></form></Panel></div></>;
}
const FORM_CONFIG = {
  student: { title: 'Add a student', submit: 'Add student', fields: [['name', 'Student full name', 'e.g. Ada Okafor'], ['gender', 'Gender', 'Select gender', 'select', ['Male', 'Female']], ['dateOfBirth', 'Date of birth', '', 'date'], ['stateOfOrigin', 'State of origin', 'e.g. Lagos'], ['className', 'Class and arm', 'Select a class', 'studentClass'], ['subjects', 'Subjects the student will do', 'Select one or more subjects', 'studentSubjects'], ['parentName', 'Parent / guardian name', 'Required'], ['parentPhone', 'Parent phone number', 'Required'], ['password', 'Temporary student password', 'At least 8 characters', 'password']] },
  teacher: { title: 'Add a teacher', submit: 'Add teacher', fields: [['name', 'Teacher full name', 'Full name'], ['email', 'Teacher email address', 'name@example.com', 'email'], ['teacherType', 'Teacher category', 'Select a category', 'select', ['class', 'subject']], ['classIds', 'Assigned classes', 'Select one or more classes', 'classes'], ['subjects', 'Subjects taught', 'Select one or more subjects', 'subjects'], ['phone', 'Phone number', 'Optional'], ['password', 'Temporary password', 'At least 8 characters', 'password']] },
  parent: { title: 'Add a parent / guardian', submit: 'Add parent', fields: [['name', 'Parent / guardian name', 'Full name'], ['email', 'Email address', 'name@example.com', 'email'], ['phone', 'Phone number', 'Optional'], ['studentAdmissionNumbers', 'Link children in this school', 'Select one or more students', 'multiStudent'], ['password', 'Temporary password', 'At least 8 characters', 'password']] },
  class: { title: 'Add a class', submit: 'Create class', fields: [['stage', 'School section', 'Select a section', 'select', ['Nursery', 'Primary', 'Junior Secondary', 'Senior Secondary']], ['name', 'Class name', 'Select a class', 'classLevel'], ['track', 'Senior secondary stream', 'Select a stream', 'select', ['Science', 'Art', 'Commercial']], ['arm', 'Arm', 'e.g. A'], ['capacity', 'Class capacity', 'e.g. 30', 'number']] },
  announcement: { title: 'New announcement', submit: 'Post announcement', fields: [['title', 'Announcement title', 'Required'], ['message', 'Message', 'Write the school notice', 'textarea']] },
  payment: { title: 'Record payment', submit: 'Save payment', fields: [['parentAuthUid', 'Parent / guardian', 'Select the parent who will receive this receipt', 'paymentParent'], ['payerName', 'Payer name (optional)', 'Defaults to the selected parent'], ['amount', 'Amount', 'Numbers only', 'number'], ['category', 'Fee category', 'Tuition, transport, etc.'], ['method', 'Payment method', 'Cash, transfer, POS']] },
  event: { title: 'Add event or deadline', submit: 'Save event', fields: [['title', 'Event or deadline', 'Required'], ['date', 'Date', '', 'date'], ['type', 'Type', 'Exam, event, holiday, deadline']] },
  period: { title: 'Set day timetable', submit: 'Save day timetable', fields: [] },
  assessment: { title: 'Schedule a test or examination', submit: 'Schedule assessment', fields: [['classId', 'Class', 'Select a class', 'class'], ['kind', 'Assessment type', 'Test', 'select', ['Test', 'Examination', 'Quiz']], ['title', 'Assessment title', 'e.g. Mid-term assessment'], ['subject', 'Subject', 'Select a subject', 'subject'], ['date', 'Date', '', 'date'], ['startTime', 'Start time', '', 'time'], ['durationMinutes', 'Duration (minutes)', 'e.g. 60', 'number']] },
  cbtExam: { title: 'Submit CBT exam for approval', submit: 'Send to administrator', fields: [['classId', 'Class', 'Select a class', 'class'], ['title', 'Exam title', 'e.g. Basic Science test'], ['subject', 'Subject', 'Select a subject', 'subject'], ['assessmentType', 'CBT category', 'Choose CA or Exam', 'select', ['CA', 'Exam']], ['startDate', 'Start date', '', 'date'], ['startTime', 'Start time', '', 'time'], ['endDate', 'Last available date', '', 'date'], ['durationMinutes', 'Duration (minutes)', 'e.g. 60', 'number']] },
};
function RecordModal({ kind, workspace, user, initialDay, initialExam, onClose, onSave }) {
  const config = FORM_CONFIG[kind];
  const isEditingCbtExam = kind === 'cbtExam' && Boolean(initialExam);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState('');
  const [teacherType, setTeacherType] = useState('');
  const [selectedStudentAdmissions, setSelectedStudentAdmissions] = useState([]);
  const [studentAvatar, setStudentAvatar] = useState(null);
  const [eventFlyer, setEventFlyer] = useState(null);
  const [audienceRoles, setAudienceRoles] = useState([]);
  const [audienceClassIds, setAudienceClassIds] = useState([]);
  const [customSubject, setCustomSubject] = useState('');
  const [timetableDay, setTimetableDay] = useState(initialDay);
  const [timetablePeriods, setTimetablePeriods] = useState(() => {
    const ownTeacher = user.role === 'teacher'
      ? workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email)
      : null;
    const existing = workspace.classTimetable.filter((period) => period.day === initialDay
      && (user.role === 'admin' || (ownTeacher?.teacherType === 'class' && period.createdBy === user.uid)));
    return existing.length
      ? existing.map(({ classId, subject, periodType, teacherName, startTime, endTime }) => ({ classId, subject, periodType: periodType || 'Lesson', teacherName, startTime, endTime }))
      : [{ classId: '', subject: '', periodType: 'Lesson', teacherName: '', startTime: '', endTime: '' }];
  });
  const [cbtQuestions, setCbtQuestions] = useState(() => initialExam?.questions?.map((question) => ({
    ...question,
    options: [...(question.options || ['', '', '', ''])],
  })) || []);
  const [cbtPdfFile, setCbtPdfFile] = useState(null);
  const [cbtPdfImporting, setCbtPdfImporting] = useState(false);
  const [cbtPdfSummary, setCbtPdfSummary] = useState('');
  if (!config) return null;

  const teacherProfile = user.role === 'teacher' && workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email);
  const availableClasses = workspace.classes.filter((item) => item.status !== 'Inactive'
    && (user.role !== 'teacher' || teacherProfile?.classIds?.includes(item.id)));
  const allSubjectOptions = [...new Set([
    ...COMMON_SUBJECTS,
    ...workspace.classTimetable.map((item) => item.subject),
    ...workspace.scheduledAssessments.map((item) => item.subject),
    ...workspace.staff.flatMap((item) => item.subjects || []),
  ].map((subject) => String(subject || '').trim()).filter(Boolean))].sort();
  const subjectOptions = user.role === 'teacher' && teacherProfile?.teacherType === 'subject'
    && ['assessment', 'cbtExam'].includes(kind)
    ? teacherProfile.subjects || []
    : allSubjectOptions;

  const selectTimetableDay = (day) => {
    setTimetableDay(day);
    const ownTeacher = user.role === 'teacher'
      ? workspace.staff.find((item) => item.authUid === user.uid || item.email === user.email)
      : null;
    const existing = workspace.classTimetable.filter((period) => period.day === day
      && (user.role === 'admin' || (ownTeacher?.teacherType === 'class' && period.createdBy === user.uid)));
    setTimetablePeriods(existing.length
      ? existing.map(({ classId, subject, periodType, teacherName, startTime, endTime }) => ({ classId, subject, periodType: periodType || 'Lesson', teacherName, startTime, endTime }))
      : [{ classId: '', subject: '', periodType: 'Lesson', teacherName: '', startTime: '', endTime: '' }]);
  };

  const importCbtPdf = async () => {
    if (!cbtPdfFile || cbtPdfImporting) return;
    setError('');
    setCbtPdfSummary('');
    setCbtPdfImporting(true);
    try {
      const { extractCbtQuestionsFromPdf } = await import('./lib/cbtPdf.js');
      const result = await extractCbtQuestionsFromPdf(cbtPdfFile);
      setCbtQuestions(result.questions);
      setCbtPdfSummary(
        `Extracted ${result.questions.length} questions from ${result.pageCount} pages. `
        + `Answer keys were found for ${result.answerKeyCount}; review every answer before publishing.`
      );
    } catch (importError) {
      setCbtQuestions([]);
      setError(importError instanceof Error ? importError.message : 'Could not extract questions from this PDF.');
    } finally {
      setCbtPdfImporting(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const formData = new FormData(event.currentTarget);
      const values = Object.fromEntries(formData.entries());
      if (['event', 'announcement'].includes(kind)) {
        values.audienceRoles = formData.getAll('audienceRoles');
        values.audienceClassIds = formData.getAll('audienceClassIds');
        if (!values.audienceRoles.length && !values.audienceClassIds.length) {
          throw new Error('Select at least one audience group or class.');
        }
      }
      if (kind === 'period') {
        values.day = timetableDay;
        values.periods = timetablePeriods;
      }
      if (['assessment', 'cbtExam'].includes(kind) && customSubject.trim()) {
        values.subject = customSubject.trim();
      }
      if (kind === 'teacher') {
        values.subjects = [...formData.getAll('subjects'), ...(customSubject.trim() ? [customSubject.trim()] : [])];
      }
      if (kind === 'student') {
        values.subjects = [...formData.getAll('subjects'), ...(customSubject.trim() ? [customSubject.trim()] : [])];
      }
      if (kind === 'event' && eventFlyer) values.flyerFile = eventFlyer;
      if (kind === 'cbtExam') {
        if (!cbtPdfFile && !initialExam) throw new Error('Upload a text-based PDF exam before publishing.');
        values.questions = validateCbtQuestions(cbtQuestions);
        if (initialExam) values.examId = initialExam.id;
      }
      if (kind === 'teacher') {
        values.classIds = formData.getAll('classIds');
      }
      if (kind === 'student' && studentAvatar) {
        values.avatarDataUri = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read the student profile photo.'));
          reader.readAsDataURL(studentAvatar);
        });
      }
      if (kind === 'parent') values.studentAdmissionNumbers = selectedStudentAdmissions;
      await onSave(kind, values);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this record.');
    } finally {
      setSaving(false);
    }
  };

  const requiredFields = ['name', 'gender', 'dateOfBirth', 'stateOfOrigin', 'className', 'parentName', 'parentPhone', 'email', 'password', 'stage', 'teacherType', 'amount', 'category', 'date', 'startDate', 'endDate', 'classId', 'subject', 'title', 'startTime', 'endTime', 'durationMinutes', 'assessmentType', 'parentAuthUid'];
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header className="modal-header">
          <div><span className="eyebrow">SCHOOL WORKSPACE</span><h2 id="modal-title">{isEditingCbtExam ? 'Edit CBT exam' : config.title}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </header>
        <form className="modal-form" onSubmit={submit}>
          {kind === 'cbtExam' && <div className="cbt-question-editor">
            <p>{isEditingCbtExam
              ? 'Update the exam details, dates, and answer key. Upload a replacement PDF if you need to replace the extracted question text or choices.'
              : 'Upload a text-based PDF. The extracted questions can be edited here; review every answer before publishing.'}</p>
            <label className="cbt-pdf-upload">{isEditingCbtExam ? 'Replace exam PDF (optional)' : 'Exam PDF'}<input type="file" accept="application/pdf,.pdf" required={!isEditingCbtExam} onChange={(event) => {
              const file = event.target.files?.[0] || null;
              if (!file) return;
              if (file.size > 15 * 1024 * 1024) {
                setError('Choose a PDF smaller than 15 MB.');
                setCbtPdfFile(null);
                event.target.value = '';
                return;
              }
              if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
                setError('Choose a PDF exam file.');
                setCbtPdfFile(null);
                event.target.value = '';
                return;
              }
              if (file.type && file.type !== 'application/pdf') {
                setError('Choose a PDF exam file.');
                setCbtPdfFile(null);
                event.target.value = '';
                return;
              }
              setError('');
              setCbtPdfFile(file);
              setCbtQuestions([]);
              setCbtPdfSummary('');
            }} /></label>
            <div className="cbt-import-actions">
              <button type="button" className="button-secondary" onClick={importCbtPdf} disabled={!cbtPdfFile || cbtPdfImporting}>
                {cbtPdfImporting ? 'Extracting questions...' : 'Extract questions'}
              </button>
              {cbtPdfFile && <span>{cbtPdfFile.name}</span>}
            </div>
            {cbtPdfSummary && <p className="cbt-import-summary" role="status">{cbtPdfSummary}</p>}
            {cbtQuestions.map((question, questionIndex) => {
              const availableOptions = question.options
                .map((text, optionIndex) => ({ text, optionIndex }))
                .filter((option) => option.text.trim());
              return <fieldset className="cbt-editor-card" key={questionIndex}>
                <legend>Question {questionIndex + 1}</legend>
                <label className="cbt-editor-stem">Question text<textarea value={question.text} rows="3" onChange={(inputEvent) => setCbtQuestions((current) => current.map((item, index) => index === questionIndex ? { ...item, text: inputEvent.target.value } : item))} required /></label>
                <p className="cbt-answer-instruction">{availableOptions.length ? 'Choose the correct answer' : 'This question has no answer choices and will not earn a point.'}</p>
                {availableOptions.length > 0 && <div className="cbt-editor-options">
                  {availableOptions.map(({ text, optionIndex }) => {
                    const selected = question.correctAnswer === optionIndex;
                    return <label className={`cbt-answer-card${selected ? ' is-selected' : ''}`} key={optionIndex}>
                      <input className="cbt-answer-radio" type="radio" name={`correct-answer-${questionIndex}`} checked={selected} onChange={() => setCbtQuestions((current) => current.map((item, index) => index === questionIndex ? { ...item, correctAnswer: optionIndex } : item))} required />
                      <span className="cbt-answer-letter">{String.fromCharCode(65 + optionIndex)}</span>
                      <span className="cbt-answer-text">{text}</span>
                      {selected && <Check className="cbt-answer-check" size={17} aria-hidden="true" />}
                    </label>;
                  })}
                </div>}
                {cbtQuestions.length > 1 && <button type="button" className="cbt-remove-question" onClick={() => setCbtQuestions((current) => current.filter((_, index) => index !== questionIndex))}><Trash2 size={14} />Remove question</button>}
              </fieldset>;
            })}
          </div>}
          <div className="modal-fields">
            {kind === 'event' && <label>Event flyer (optional, JPEG, PNG, or WebP)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const file = event.target.files?.[0] || null;
              if (file && file.size > 5 * 1024 * 1024) {
                setError('Choose an event flyer smaller than 5 MB.');
                setEventFlyer(null);
                event.target.value = '';
                return;
              }
              setError('');
              setEventFlyer(file);
            }} /></label>}
            {['event', 'announcement'].includes(kind) && <div className="notification-audience-picker">
              <p>Choose who should receive this {kind}. Select one or more groups, classes, or both.</p>
              <fieldset className="class-checkbox-field">
                <legend>Audience groups</legend>
                <label><input type="checkbox" checked={audienceRoles.length === Object.keys(AUDIENCE_ROLE_LABELS).length} onChange={(event) => setAudienceRoles(event.target.checked ? Object.keys(AUDIENCE_ROLE_LABELS) : [])} />Everyone in the school</label>
                {Object.entries(AUDIENCE_ROLE_LABELS).map(([role, label]) => <label key={role}><input type="checkbox" name="audienceRoles" value={role} checked={audienceRoles.includes(role)} onChange={(event) => setAudienceRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} />{label}</label>)}
              </fieldset>
              <fieldset className="class-checkbox-field">
                <legend>Classes (optional)</legend>
                {availableClasses.length
                  ? availableClasses.map((schoolClass) => <label key={schoolClass.id}><input type="checkbox" name="audienceClassIds" value={schoolClass.id} checked={audienceClassIds.includes(schoolClass.id)} onChange={(event) => setAudienceClassIds((current) => event.target.checked ? [...current, schoolClass.id] : current.filter((item) => item !== schoolClass.id))} />{classLabel(schoolClass)}</label>)
                  : <small>No active classes available.</small>}
              </fieldset>
            </div>}
            {['assessment', 'cbtExam', 'teacher', 'student'].includes(kind) && <label>Custom subject (Coding, Music, etc.)<input value={customSubject} onChange={(event) => setCustomSubject(event.target.value)} placeholder="Enter a subject manually" /></label>}
            {kind === 'cbtExam' && <p className="cbt-schedule-note">School score format: CA = {CBT_CA_MAX_SCORE} marks, Exam = {CBT_EXAM_MAX_SCORE} marks. Choose the category above. CBT percentages are averaged for that category and subject, saved to the class results, and sent for administrator approval. The exam opens once at the selected start time; its timer begins when each student starts.</p>}
            {kind === 'student' && <label>Student profile photo (required)<input type="file" accept="image/jpeg,image/png,image/webp" required onChange={(event) => {
              const file = event.target.files?.[0] || null;
              if (!file) {
                setStudentAvatar(null);
                return;
              }
              if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                setError('Choose a JPEG, PNG, or WebP student profile photo.');
                setStudentAvatar(null);
                event.target.value = '';
                return;
              }
              if (file.size > 5 * 1024 * 1024) {
                setError('Choose a student profile photo smaller than 5 MB.');
                setStudentAvatar(null);
                event.target.value = '';
                return;
              }
              setError('');
              setStudentAvatar(file);
            }} /></label>}
            {kind === 'period' && <>
              <label>Day<select value={timetableDay} onChange={(event) => selectTimetableDay(event.target.value)}>{WEEK_DAYS.map((day) => <option key={day}>{day}</option>)}</select></label>
              <div className="timetable-period-editor">
                {timetablePeriods.map((period, periodIndex) => <fieldset className="timetable-period-card" key={periodIndex}>
                  <legend>Period {periodIndex + 1}</legend>
                  <label>Class<select value={period.classId} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, classId: event.target.value } : item))} required><option value="">Select a class</option>{availableClasses.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}</select></label>
                  <label>Period type<select value={period.periodType || 'Lesson'} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, periodType: event.target.value, subject: event.target.value === 'Lesson' || event.target.value === 'Other' ? '' : event.target.value } : item))}>{TIMETABLE_PERIOD_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
                  {(period.periodType || 'Lesson') === 'Lesson' && <>
                    <label>Subject<select value={period.subject} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, subject: event.target.value, customSubject: '' } : item))} required={!period.customSubject}><option value="">Select a subject</option>{subjectOptions.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>
                    <label>Or enter a custom subject<input value={period.customSubject || ''} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, customSubject: event.target.value, subject: '' } : item))} placeholder="e.g. Coding or Music" /></label>
                  </>}
                  {['Extra-curricular subject', 'School activity', 'Other'].includes(period.periodType) && <label>{period.periodType === 'Extra-curricular subject' ? 'Extra-curricular subject name' : period.periodType === 'School activity' ? 'School activity name' : 'Activity name'}<input value={period.subject} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, subject: event.target.value } : item))} placeholder={period.periodType === 'Extra-curricular subject' ? 'e.g. Coding club' : 'Enter activity name'} required /></label>}
                  <label>Teacher (optional)<select value={period.teacherName} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, teacherName: event.target.value } : item))}><option value="">Not assigned</option>{workspace.staff.filter((item) => item.role === 'teacher').map((teacher) => <option key={teacher.id} value={teacher.name}>{teacher.name}</option>)}</select></label>
                  <div className="form-two"><label>Start time<input type="time" value={period.startTime} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, startTime: event.target.value } : item))} required /></label><label>End time<input type="time" value={period.endTime} onChange={(event) => setTimetablePeriods((current) => current.map((item, index) => index === periodIndex ? { ...item, endTime: event.target.value } : item))} required /></label></div>
                  {timetablePeriods.length > 1 && <button className="timetable-remove-period" type="button" onClick={() => setTimetablePeriods((current) => current.filter((_, index) => index !== periodIndex))}><Trash2 size={14} />Remove period</button>}
                </fieldset>)}
                <button className="button-secondary timetable-add-period" type="button" onClick={() => setTimetablePeriods((current) => [...current, { classId: '', subject: '', periodType: 'Lesson', teacherName: '', startTime: '', endTime: '' }])}><Plus size={15} />Add period</button>
              </div>
            </>}
            {config.fields.map(([name, label, placeholder, type = 'text', options]) => {
              if (kind === 'teacher' && name === 'subjects' && teacherType !== 'subject') return null;
              if (type === 'textarea') {
                return <label key={name}>{label}<textarea name={name} placeholder={placeholder} rows="4" required={['title', 'message', 'questions'].includes(name)} /></label>;
              }
              if (type === 'select') {
                return (
                  <label key={name}>{label}
                    <select
                      name={name}
                      defaultValue={kind === 'cbtExam' && name === 'assessmentType' ? initialExam?.assessmentType || 'CA' : kind === 'cbtExam' && initialExam ? initialExam[name] || '' : name === 'day' ? 'Monday' : ''}
                      required={requiredFields.includes(name)}
                      onChange={name === 'stage'
                        ? (event) => setStage(event.target.value)
                        : name === 'teacherType' ? (event) => setTeacherType(event.target.value) : undefined}
                    >
                      <option value="" disabled>{placeholder}</option>
                      {options.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </label>
                );
              }
              if (type === 'classLevel') {
                return <label key={name}>{label}<select name={name} defaultValue="" required disabled={!stage}><option value="" disabled>{stage ? placeholder : 'Select a school section first'}</option>{(CLASS_LEVELS[stage] || []).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
              }
              if (type === 'studentClass') {
                return <label key={name}>{label}<select name={name} defaultValue="" required><option value="" disabled>{availableClasses.length ? placeholder : 'Create a class first'}</option>{availableClasses.map((item) => <option key={item.id} value={classLabel(item)}>{classLabel(item)}</option>)}</select></label>;
              }
              if (type === 'class') {
                return <label key={name}>{label}<select name={name} defaultValue={initialExam && name === 'classId' ? initialExam.classId : ''} required><option value="" disabled>{placeholder}</option>{availableClasses.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}</select></label>;
              }
              if (type === 'paymentParent') {
                const parents = workspace.staff.filter((member) => member.role === 'parent'
                  && (member.authUid || member.id)
                  && String(member.status || 'Active').toLowerCase() === 'active');
                return <label key={name}>{label}<select name={name} defaultValue="" required><option value="" disabled>{parents.length ? placeholder : 'Add an active parent account first'}</option>{parents.map((parent) => <option key={parent.authUid || parent.id} value={parent.authUid || parent.id}>{parent.name} · {parent.studentAdmissionNumbers?.length || (parent.studentAdmissionNumber ? 1 : 0)} linked student(s)</option>)}</select></label>;
              }
              if (type === 'classes') {
                return (
                  <fieldset key={name} className="class-checkbox-field">
                    <legend>{label}</legend>
                    {availableClasses.length
                      ? availableClasses.map((item) => <label key={item.id}><input type="checkbox" name={name} value={item.id} />{classLabel(item)}</label>)
                      : <small>Create a class before assigning teachers.</small>}
                  </fieldset>
                );
              }
              if (type === 'subjects') {
                return <fieldset key={name} className="class-checkbox-field"><legend>{label}</legend>{subjectOptions.map((subject) => <label key={subject}><input type="checkbox" name={name} value={subject} />{subject}</label>)}</fieldset>;
              }
              if (type === 'studentSubjects') {
                return <fieldset key={name} className="class-checkbox-field"><legend>{label}</legend>{allSubjectOptions.length ? allSubjectOptions.map((subject) => <label key={subject}><input type="checkbox" name={name} value={subject} />{subject}</label>) : <small>No subjects are available. Add subjects to the school timetable first.</small>}</fieldset>;
              }
              if (type === 'multiStudent') {
                return <StudentAssignmentPicker
                  key={name}
                  students={workspace.students}
                  selectedAdmissions={selectedStudentAdmissions}
                  onChange={setSelectedStudentAdmissions}
                  label={label}
                  emptyMessage="Add students before linking a parent account."
                />;
              }
              if (type === 'subject') {
                return <label key={name}>{label}<select name={name} defaultValue={initialExam && name === 'subject' ? initialExam.subject : ''} required={requiredFields.includes(name)}><option value="" disabled>{placeholder}</option>{subjectOptions.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>;
              }
              if (type === 'password') {
                return <PasswordInput key={name} label={label} name={name} placeholder={placeholder} minLength="8" autoComplete="new-password" required={requiredFields.includes(name)} />;
              }
              const cbtDefault = initialExam?.[name]
                || (kind === 'cbtExam' && name === 'startTime' ? '00:00' : '')
                || (kind === 'cbtExam' && name === 'durationMinutes' ? '60' : undefined);
              return <label key={name}>{label}<input name={name} type={type} placeholder={placeholder} defaultValue={initialExam && kind === 'cbtExam' ? cbtDefault : kind === 'cbtExam' && name === 'durationMinutes' ? '60' : undefined} min={type === 'number' ? kind === 'cbtExam' && name === 'durationMinutes' ? '1' : '0' : undefined} step={kind === 'cbtExam' && name === 'durationMinutes' ? '1' : undefined} minLength={type === 'password' ? 8 : undefined} required={requiredFields.includes(name)} /></label>;
            })}
          </div>
          {error && <div className="form-alert" role="alert">{error}</div>}
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={onClose}>Cancel</button>
            <button className="button-primary" disabled={saving}>{saving ? 'Saving…' : isEditingCbtExam ? 'Save exam changes' : config.submit}<ArrowRight size={16} /></button>
          </div>
        </form>
      </section>
    </div>
  );
}

function PaymentReceiptDialog({ payment, workspace, onClose }) {
  return <div className="modal-backdrop payment-receipt-backdrop">
    <section className="payment-receipt-dialog" role="dialog" aria-modal="true" aria-labelledby="payment-receipt-title">
      <header className="payment-receipt-dialog-header">
        <div><span className="eyebrow">PAYMENT RECEIPT</span><h2 id="payment-receipt-title">{payment.receiptNumber}</h2></div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close receipt"><X size={19} /></button>
      </header>
      <article className="payment-receipt-print">
        {workspace.profile.logoDataUri && <img className="payment-receipt-watermark" src={workspace.profile.logoDataUri} alt="" aria-hidden="true" />}
        <header className="payment-receipt-brand">
          {workspace.profile.logoDataUri && <img src={workspace.profile.logoDataUri} alt="" />}
          <div><strong>{schoolDisplayName(workspace)}</strong><small>{workspace.profile.address || workspace.profile.schoolAddress || ''}</small></div>
        </header>
        <div className="payment-receipt-title-row"><div><span>OFFICIAL RECEIPT</span><strong>{payment.receiptNumber}</strong></div><span className="status-tag status-active">PAID</span></div>
        <dl className="payment-receipt-details">
          <div><dt>Date</dt><dd>{formattedDate(payment.date)}</dd></div>
          <div><dt>Received from</dt><dd>{payment.payerName}</dd></div>
          <div><dt>Linked student(s)</dt><dd>{payment.studentName || payment.studentAdmissionNumber || 'Parent account'}</dd></div>
          {payment.className && <div><dt>Class</dt><dd>{payment.className}</dd></div>}
          <div><dt>Fee category</dt><dd>{payment.category}</dd></div>
          <div><dt>Payment method</dt><dd>{payment.method || 'Transfer'}</dd></div>
          {Number(payment.platformFee) > 0 && <div><dt>Edu-Meet transaction fee</dt><dd>{money(payment.platformFee, payment.currency || workspace.profile.currency)}</dd></div>}
        </dl>
        <div className="payment-receipt-total"><span>Amount received</span><strong>{money(payment.amount, payment.currency || workspace.profile.currency)}</strong></div>
        <footer className="payment-receipt-footer">Recorded by {payment.recordedBy || 'School administrator'}</footer>
      </article>
      <div className="payment-receipt-actions"><button className="button-secondary" type="button" onClick={onClose}>Close</button><button className="button-primary" type="button" onClick={() => printPage('print-payment-receipt')}><Printer size={16} /> Print receipt</button></div>
    </section>
  </div>;
}

function IdCardDialog({ card, workspace, onClose, onGenerateStudentCredentials }) {
  const { person, type, identifier } = card;
  const [credentials, setCredentials] = useState(null);
  const [credentialError, setCredentialError] = useState('');
  const [credentialBusy, setCredentialBusy] = useState(false);
  const schoolName = schoolDisplayName(workspace);
  const schoolMotto = workspace.profile.motto || workspace.profile.reportCardMotto || 'Knowledge, Discipline and Excellence';
  const idAccent = /^#[0-9A-F]{6}$/i.test(workspace.profile.reportCardAccent || '')
    ? workspace.profile.reportCardAccent
    : '#0752A0';
  const assignedClasses = (person.classIds || [])
    .map((classId) => workspace.classes.find((schoolClass) => schoolClass.id === classId))
    .filter(Boolean)
    .map(classLabel);
  const detail = type === 'Student'
    ? person.className || 'Class not assigned'
    : assignedClasses.join(', ') || 'Teacher';
  const generateCredentials = async () => {
    if (!window.confirm("This resets the student's current password. Generate a temporary password to share securely?")) return;
    setCredentialError('');
    setCredentialBusy(true);
    try {
      setCredentials(await onGenerateStudentCredentials(person.admissionNumber));
    } catch (error) {
      setCredentialError(error instanceof Error ? error.message : 'Could not generate student login details.');
    } finally {
      setCredentialBusy(false);
    }
  };
  return <div className="modal-backdrop id-card-backdrop">
    <section className="id-card-dialog" role="dialog" aria-modal="true" aria-labelledby="id-card-dialog-title">
      <header className="id-card-dialog-header">
        <div><span className="eyebrow">ID CARD GENERATED</span><h2 id="id-card-dialog-title">{type} ID card</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close ID card"><X size={19} /></button>
      </header>
      <article className="print-id-card print-id-card-school" style={{ '--id-accent': idAccent }}>
        <div className="print-id-card-waves" aria-hidden="true"><span /><span /><span /></div>
        <header className="print-id-card-brand">
          {workspace.profile.logoDataUri ? <img src={workspace.profile.logoDataUri} alt="" /> : <span className="print-id-logo-fallback"><School size={17} /></span>}
          <div><strong>{schoolName}</strong><small>{schoolMotto}</small></div>
        </header>
        <div className="print-id-card-body">
          <div className="print-id-photo">{person.avatarUrl || person.photoUrl ? <img src={person.avatarUrl || person.photoUrl} alt={person.name} /> : <span>{person.name?.trim().charAt(0).toUpperCase() || '?'}</span>}</div>
          <div className="print-id-details">
            <span className="print-id-role">{type.toUpperCase()}</span>
            <h3>{person.name}</h3>
            <span className="print-id-detail">{detail}</span>
            <div className="print-id-number"><small>{type === 'Student' ? 'MATRIC NUMBER' : 'STAFF ID'}</small><strong>{identifier}</strong></div>
          </div>
        </div>
        <footer className="print-id-footer">
          <span>{type === 'Student' ? 'STUDENT IDENTITY CARD' : 'STAFF IDENTITY CARD'}</span>
          <span className="id-card-admin-signature">
            {workspace.profile.adminSignatureUrl && <img src={workspace.profile.adminSignatureUrl} alt="Administrator signature" />}
            <strong>School Administrator</strong>
            <small>Administrator</small>
          </span>
          <span>{workspace.profile.session || '2026/2027'}</span>
        </footer>
      </article>
      {card.allowCredentialReset && <section className="id-card-credentials">
        <div><strong>Student portal login</strong><small>Generating a new temporary password resets the current student password.</small></div>
        {credentials ? <dl>
          <div><dt>Matric number</dt><dd>{credentials.admissionNumber}</dd></div>
          <div><dt>Temporary password</dt><dd>{credentials.temporaryPassword}</dd></div>
        </dl> : <button className="button-secondary" type="button" disabled={credentialBusy} onClick={generateCredentials}>{credentialBusy ? 'Generating…' : 'Generate login details'}</button>}
        {credentialError && <p className="form-alert" role="alert">{credentialError}</p>}
      </section>}
      <p className="id-card-hint">Print this card or choose "Save as PDF" in the print dialog. Keep login details private; they are not printed on the card.</p>
      <div className="id-card-dialog-actions"><button className="button-secondary" onClick={onClose}>Close</button><button className="button-primary" onClick={() => window.print()}><Printer size={16} /> Print ID card</button></div>
    </section>
  </div>;
}

export default App;
