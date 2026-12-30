import { supabase } from './supabase.js';
import { queueSyncOperation } from './offline.js';

const emptyWorkspace = {
  profile: { schoolName: '', name: '', email: '', phone: '', address: '', session: '2026/2027', term: 'First term', currency: 'NGN' },
  students: [], staff: [], classes: [], attendance: [], classTimetable: [], scheduledAssessments: [],
  cbtExams: [], cbtAttempts: [], announcements: [], events: [], payments: [], feeCharges: [],
};

const localDemoAccessKey = (user) => `@edu-meet/demo-access/${user.schoolId}/${user.uid}`;
export const isUuid = (value) => typeof value === 'string'
  && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const assertSchoolUuid = (schoolId) => {
  if (!isUuid(schoolId)) {
    throw new Error('This action needs a valid school account. Reconnect while online or contact your school administrator.');
  }
};
const isMissingDemoAccessSchema = (error) => ['PGRST202', 'PGRST205', '42P01'].includes(error?.code);
const platformRpcError = (error, fallback) => new Error(
  error?.code === 'PGRST202'
    ? `${fallback} A required Supabase function is missing from the database schema cache. Apply the migrations with "supabase db push", then reload the page.`
    : error?.message || fallback
);
const cbtRpcErrorMessage = (error, fallback) => {
  const details = [error?.message, error?.details, error?.hint]
    .filter((value) => typeof value === 'string' && value.trim());
  if (error?.code) details.push(`Error code: ${error.code}`);
  if (details.length) return details.join(' — ');
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
};
const isMissingAdminSignatureColumn = (error) => {
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return /admin_signature_url/i.test(message)
    && (['42703', 'PGRST204'].includes(error?.code) || /column .* does not exist|schema cache/i.test(message));
};

function readLocalDemoAccess(user) {
  try {
    return JSON.parse(localStorage.getItem(localDemoAccessKey(user)) || '[]');
  } catch (error) {
    throw new Error(`Could not read demo access state: ${error instanceof Error ? error.message : 'local storage is unavailable.'}`);
  }
}

function saveLocalDemoAccess(user, grant) {
  const grants = readLocalDemoAccess(user).filter((item) => !(item.feature === grant.feature && item.scope_key === grant.scope_key));
  localStorage.setItem(localDemoAccessKey(user), JSON.stringify([...grants, grant]));
}

export function normalizeWorkspace(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return structuredClone(emptyWorkspace);
  return Object.fromEntries(Object.entries(emptyWorkspace).map(([key, fallback]) => [
    key,
    key === 'profile'
      ? { ...fallback, ...(value.profile && typeof value.profile === 'object' ? value.profile : {}) }
      : Array.isArray(value[key]) ? value[key] : [],
  ]));
}

export async function loadAuthenticatedContext(authUser) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data: isPlatformAdmin, error } = await supabase.rpc('is_platform_admin');
  if (error) {
    if (['PGRST202', '42883'].includes(error.code)) return loadSchoolContext(authUser);
    throw error;
  }
  if (!isPlatformAdmin) return loadSchoolContext(authUser);

  const workspace = normalizeWorkspace(null);
  workspace.profile.schoolName = 'Edu-Meet Platform';
  return {
    user: {
      uid: authUser.id,
      id: authUser.id,
      name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'Platform administrator',
      email: authUser.email || '',
      schoolId: '',
      schoolName: 'Edu-Meet Platform',
      role: 'super-admin',
      status: 'Active',
      phone: '',
    },
    workspace,
  };
}

export async function getPlatformAdminDashboard() {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.rpc('get_platform_admin_dashboard');
  if (error) {
    if (error.code === '42501') throw new Error('This account is not authorized to view platform data.');
    throw new Error(error.message || 'Could not load platform dashboard data.');
  }
  if (!data || !Array.isArray(data.schools) || !data.totals) {
    throw new Error('The platform dashboard returned incomplete data.');
  }
  return data;
}

export async function getPlatformSchoolDetails(schoolId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const { data, error } = await supabase.rpc('get_platform_school_details', {
    target_school_id: schoolId,
  });
  if (error) {
    if (error.code === '42501') throw new Error('This account is not authorized to view school details.');
    throw platformRpcError(error, 'Could not load school details.');
  }
  if (!data || !data.school || !Array.isArray(data.members) || !Array.isArray(data.transactions)) {
    throw new Error('The school details response was incomplete.');
  }
  return data;
}

const opportunityFlyerBucket = 'platform-opportunity-flyers';
const opportunityFlyerUrlCache = new Map();
const mapOpportunity = async (opportunity) => {
  const cachedUrl = opportunityFlyerUrlCache.get(opportunity.flyerPath);
  if (cachedUrl && cachedUrl.expiresAt > Date.now() + 5 * 60 * 1000) {
    return { ...opportunity, flyerUrl: cachedUrl.url, flyerUrlExpiresAt: cachedUrl.expiresAt };
  }
  const { data, error } = await supabase.storage.from(opportunityFlyerBucket)
    .createSignedUrl(opportunity.flyerPath, 24 * 60 * 60);
  if (error) throw error;
  if (!data?.signedUrl) throw new Error('Could not create a secure link for an opportunity flyer.');
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  opportunityFlyerUrlCache.set(opportunity.flyerPath, { url: data.signedUrl, expiresAt });
  return {
    ...opportunity,
    flyerUrl: data.signedUrl,
    flyerUrlExpiresAt: expiresAt,
  };
};

export async function listOpportunityHubItems() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('list_opportunity_hub_items');
  if (error) throw platformRpcError(error, 'Could not load opportunities.');
  if (!Array.isArray(data)) throw new Error('The Opportunity Hub returned an invalid response.');
  return Promise.all(data.map(mapOpportunity));
}

export async function publishPlatformOpportunity({ title, description, applyUrl, audienceRoles, flyerFile }) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const extension = extensions[flyerFile?.type];
  if (!extension) throw new Error('Choose a JPEG, PNG, or WebP opportunity flyer.');
  if (flyerFile.size > 5 * 1024 * 1024) throw new Error('Choose an opportunity flyer smaller than 5 MB.');

  const normalizedTitle = String(title || '').trim();
  const normalizedDescription = String(description || '').trim();
  const normalizedAudiences = [...new Set(audienceRoles || [])];
  let parsedApplyUrl;
  try {
    parsedApplyUrl = new URL(String(applyUrl || '').trim());
  } catch {
    throw new Error('Enter a valid application link beginning with http:// or https://.');
  }
  if (!normalizedTitle || normalizedTitle.length > 150) throw new Error('Enter an opportunity title of 1 to 150 characters.');
  if (!normalizedDescription || normalizedDescription.length > 5000) throw new Error('Enter a description of 1 to 5000 characters.');
  if (!['http:', 'https:'].includes(parsedApplyUrl.protocol)) throw new Error('Application links must use http:// or https://.');
  if (!normalizedAudiences.length || normalizedAudiences.some((role) => !['school_admin', 'staff', 'parent', 'student'].includes(role))) {
    throw new Error('Select at least one valid opportunity audience.');
  }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) throw new Error('Sign in as a platform administrator to publish opportunities.');
  const flyerPath = `${authData.user.id}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from(opportunityFlyerBucket).upload(flyerPath, flyerFile, {
    contentType: flyerFile.type,
    upsert: false,
  });
  if (uploadError) throw uploadError;

  let published;
  try {
    const { data, error } = await supabase.rpc('publish_platform_opportunity', {
      target_title: normalizedTitle,
      target_description: normalizedDescription,
      target_flyer_path: flyerPath,
      target_apply_url: parsedApplyUrl.toString(),
      target_audience_roles: normalizedAudiences,
    });
    if (error) throw error;
    published = data;
  } catch (error) {
    const message = error?.code === 'PGRST202'
      ? platformRpcError(error, 'Could not publish the opportunity.').message
      : error instanceof Error ? error.message : 'Could not publish the opportunity.';
    const { error: cleanupError } = await supabase.storage.from(opportunityFlyerBucket).remove([flyerPath]);
    if (cleanupError) {
      throw new Error(`${message} The uploaded flyer could not be removed: ${cleanupError.message}`);
    }
    throw new Error(message);
  }
  if (!published || !published.id || published.flyerPath !== flyerPath) {
    throw new Error('The published opportunity response was incomplete.');
  }
  return mapOpportunity(published);
}

export async function deletePlatformOpportunity(opportunityId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  if (!isUuid(opportunityId)) throw new Error('Choose a valid opportunity to delete.');

  const { data, error } = await supabase.rpc('delete_platform_opportunity', {
    target_opportunity_id: opportunityId,
  });
  if (error) {
    if (error.code === '42501') throw new Error('Only platform administrators can delete opportunities.');
    throw platformRpcError(error, 'Could not delete the opportunity.');
  }
  if (!data || data.id !== opportunityId || typeof data.flyerPath !== 'string') {
    throw new Error('The opportunity deletion response was incomplete.');
  }

  opportunityFlyerUrlCache.delete(data.flyerPath);
  const { error: flyerError } = await supabase.storage.from(opportunityFlyerBucket).remove([data.flyerPath]);
  return {
    id: data.id,
    flyerCleanupError: flyerError
      ? `The opportunity was deleted, but its flyer could not be removed: ${flyerError.message}`
      : '',
  };
}

export async function deleteInactivePlatformSchool(schoolId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);

  const { error } = await supabase.rpc('delete_inactive_platform_school', {
    target_school_id: schoolId,
  });
  if (error) {
    if (error.code === '42501') throw new Error('This account is not authorized to delete schools.');
    throw new Error(error.message || 'Could not delete the inactive school.');
  }
}

export async function setPlatformSchoolStatus(schoolId, status, reason = '') {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const { error } = await supabase.rpc('set_platform_school_status', {
    target_school_id: schoolId,
    target_status: status,
    reason,
  });
  if (error) throw new Error(error.message || 'Could not update the school status.');
}

export async function listPlatformUsers() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('list_platform_users');
  if (error) throw platformRpcError(error, 'Could not load platform users.');
  return Array.isArray(data) ? data : [];
}

export async function setPlatformUserStatus(userId, status, reason = '') {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { error } = await supabase.rpc('set_platform_user_status', {
    target_user_id: userId,
    target_status: status,
    reason,
  });
  if (error) throw new Error(error.message || 'Could not update the user status.');
}

export async function setPlatformAdmin(userId, enabled) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { error } = await supabase.rpc('set_platform_admin', {
    target_user_id: userId,
    should_be_admin: enabled,
  });
  if (error) throw new Error(error.message || 'Could not update platform administrator access.');
}

export async function listPlatformAuditLogs(limit = 100) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('list_platform_audit_logs', { limit_count: limit });
  if (error) throw platformRpcError(error, 'Could not load audit logs.');
  return Array.isArray(data) ? data : [];
}

export async function getPlatformSettings() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('get_platform_settings');
  if (error) throw platformRpcError(error, 'Could not load platform settings.');
  return data && typeof data === 'object' ? data : {};
}

export async function updatePlatformSetting(key, value) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { error } = await supabase.rpc('update_platform_setting', {
    setting_key: key,
    setting_value: value,
  });
  if (error) throw new Error(error.message || 'Could not update the platform setting.');
}

export async function loadSchoolContext(authUser) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const fallbackUser = {
    uid: authUser.id,
    id: authUser.id,
    name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'School user',
    email: authUser.email || '',
    schoolId: authUser.user_metadata?.school_id || '',
    schoolName: ['Your school', 'School name', 'SCHOOL'].includes(authUser.user_metadata?.school_name)
      ? ''
      : authUser.user_metadata?.school_name || '',
    role: authUser.user_metadata?.role || 'admin',
    status: 'Active',
    phone: '',
    admissionNumber: '',
    className: '',
  };

  const { data: profileRows = [], error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .limit(1);
  if (profileError && profileError.code !== 'PGRST116') throw profileError;
  const profile = Array.isArray(profileRows) && profileRows.length ? profileRows[0] : null;

  const schoolId = profile?.school_id || authUser.user_metadata?.school_id || '';
  if (!isUuid(schoolId)) {
    throw new Error('This account is not linked to a valid school. Contact your school administrator.');
  }
  const { data: schoolRows = [], error: schoolError } = await supabase
    .from('schools')
    .select('name, school_code, phone, address, logo_url, motto')
    .eq('id', schoolId)
    .limit(1);
  if (schoolError && schoolError.code !== 'PGRST116') throw schoolError;
  const school = Array.isArray(schoolRows) && schoolRows.length ? schoolRows[0] : null;
  let adminSignatureUrl = '';
  let adminSignatureUnavailable = false;
  if (school) {
    const { data: signatureRow, error: signatureError } = await supabase
      .from('schools')
      .select('admin_signature_url')
      .eq('id', schoolId)
      .maybeSingle();
    if (signatureError && isMissingAdminSignatureColumn(signatureError)) {
      adminSignatureUnavailable = true;
    } else if (signatureError) {
      throw signatureError;
    } else {
      adminSignatureUrl = signatureRow?.admin_signature_url || '';
    }
  }

  const { data: workspaceData, error: workspaceError } = await supabase.rpc('get_my_school_workspace');
  if (workspaceError && workspaceError.code !== 'PGRST116') throw workspaceError;

  const workspace = normalizeWorkspace(workspaceData && typeof workspaceData === 'object' ? workspaceData : null);
  const schoolName = school?.name || workspace.profile.schoolName || fallbackUser.schoolName;
  if (profile?.role === 'admin') {
    const { data: staffProfiles, error: staffProfilesError } = await supabase
      .from('profiles')
      .select('id, role, full_name, email, phone, staff_id, class_ids, teacher_type, teacher_subject, teacher_subjects, linked_student_admission_number, linked_student_admission_numbers, status')
      .eq('school_id', schoolId)
      .in('role', ['teacher', 'parent']);
    if (staffProfilesError) throw staffProfilesError;

    const matchedWorkspaceRecords = new Set();
    const directoryStaff = (staffProfiles || []).map((staffProfile) => {
      const email = String(staffProfile.email || '').toLowerCase();
      const existing = workspace.staff.find((record) =>
        record.authUid === staffProfile.id
        || record.id === staffProfile.id
        || (email && String(record.email || '').toLowerCase() === email)
      );
      if (existing) matchedWorkspaceRecords.add(existing);
      const linkedAdmissions = Array.isArray(staffProfile.linked_student_admission_numbers)
        ? staffProfile.linked_student_admission_numbers
        : staffProfile.linked_student_admission_number ? [staffProfile.linked_student_admission_number] : [];
      return {
        ...existing,
        id: existing?.id || staffProfile.id,
        authUid: staffProfile.id,
        name: staffProfile.full_name || existing?.name || '',
        email: staffProfile.email || existing?.email || '',
        phone: staffProfile.phone || existing?.phone || '',
        role: staffProfile.role,
        status: staffProfile.status || existing?.status || 'Active',
        ...(staffProfile.role === 'teacher' ? {
          staffId: staffProfile.staff_id || existing?.staffId || '',
          teacherType: staffProfile.teacher_type || existing?.teacherType || 'class',
          classIds: Array.isArray(staffProfile.class_ids) ? staffProfile.class_ids : existing?.classIds || [],
          subject: staffProfile.teacher_subject || existing?.subject || '',
          subjects: Array.isArray(staffProfile.teacher_subjects) ? staffProfile.teacher_subjects : existing?.subjects || [],
        } : {
          studentAdmissionNumber: linkedAdmissions[0] || existing?.studentAdmissionNumber || '',
          studentAdmissionNumbers: linkedAdmissions.length ? linkedAdmissions : existing?.studentAdmissionNumbers || [],
        }),
      };
    });
    workspace.staff = [
      ...directoryStaff,
      ...workspace.staff.filter((record) => !matchedWorkspaceRecords.has(record)),
    ];
  }
  workspace.profile = {
    ...workspace.profile,
    schoolName,
    schoolCode: school?.school_code || workspace.profile.schoolCode || '',
    phone: school?.phone || workspace.profile.phone || '',
    address: school?.address || workspace.profile.address || '',
    logoDataUri: school?.logo_url || workspace.profile.logoDataUri || '',
    adminSignatureUrl,
    adminSignatureUnavailable,
    reportCardMotto: school?.motto || workspace.profile.reportCardMotto || '',
    name: profile?.full_name || fallbackUser.name,
    email: authUser.email || profile?.email || fallbackUser.email,
  };

  if (profile?.role === 'admin') {
    const { data: studentProfiles, error: studentProfilesError } = await supabase
      .from('profiles')
      .select('id, admission_number, avatar_url')
      .eq('school_id', schoolId)
      .eq('role', 'student');
    if (studentProfilesError) throw studentProfilesError;
    const profilesById = new Map((studentProfiles || []).map((item) => [item.id, item]));
    const profilesByAdmission = new Map((studentProfiles || [])
      .filter((item) => item.admission_number)
      .map((item) => [String(item.admission_number).toUpperCase(), item]));
    workspace.students = workspace.students.map((student) => {
      const studentProfile = profilesById.get(student.authUid || student.id)
        || profilesByAdmission.get(String(student.admissionNumber || '').toUpperCase());
      return studentProfile ? {
        ...student,
        authUid: student.authUid || studentProfile.id,
        avatarUrl: studentProfile.avatar_url || student.avatarUrl || '',
      } : student;
    });
  }

  let studentRecord = profile?.role === 'student'
    ? workspace.students.find((student) => student.admissionNumber?.toUpperCase() === profile?.admission_number?.toUpperCase())
    : null;
  if (studentRecord) {
    studentRecord = {
      ...studentRecord,
      authUid: authUser.id,
      avatarUrl: profile.avatar_url || studentRecord.avatarUrl || '',
    };
    const admissionNumber = String(studentRecord.admissionNumber || '').toUpperCase();
    workspace.students = workspace.students.map((student) => String(student.admissionNumber || '').toUpperCase() === admissionNumber
      ? studentRecord
      : student);
  }

  if (profile?.role === 'parent') {
    const { data: parentWorkspace, error: parentWorkspaceError } = await supabase.rpc('get_my_parent_students');
    if (parentWorkspaceError) throw parentWorkspaceError;
    if (parentWorkspace && typeof parentWorkspace === 'object') {
      workspace.students = parentWorkspace.students || [];
      workspace.classes = parentWorkspace.classes || [];
      workspace.attendance = parentWorkspace.attendance || [];
      workspace.classTimetable = parentWorkspace.classTimetable || [];
      workspace.scheduledAssessments = parentWorkspace.scheduledAssessments || [];
    }
  }

  let classParentsUnavailable = false;
  if (profile?.role === 'teacher' && (profile?.teacher_type || 'class') === 'class') {
    const { data: classParents, error: classParentsError } = await supabase.rpc('get_my_class_parents');
    if (classParentsError) {
      if (classParentsError.code === 'PGRST202' || /get_my_class_parents/i.test(classParentsError.message || '')) {
        classParentsUnavailable = true;
      } else {
        throw new Error(classParentsError.message || 'Could not load parents linked to your classes.');
      }
    } else {
      workspace.staff = [
        ...workspace.staff.filter((staffMember) => staffMember.role === 'teacher'),
        ...(Array.isArray(classParents) ? classParents : []),
      ];
    }
  } else if (profile?.role === 'teacher') {
    workspace.staff = workspace.staff.filter((staffMember) => staffMember.role !== 'parent');
    workspace.students = workspace.students.map((student) => {
      const visibleStudent = { ...student };
      delete visibleStudent.parentName;
      delete visibleStudent.parentPhone;
      return visibleStudent;
    });
  }

  const { data: cbtData, error: cbtError } = await supabase.rpc('get_my_cbt_data');
  if (cbtError) throw cbtError;
  if (cbtData && typeof cbtData === 'object') {
    workspace.cbtExams = cbtData.exams || [];
    workspace.cbtAttempts = cbtData.attempts || [];
  }

  const user = {
    uid: authUser.id,
    id: studentRecord?.id || authUser.id,
    name: profile?.full_name || fallbackUser.name,
    email: authUser.email || profile?.email || fallbackUser.email,
    schoolId: schoolId,
    schoolName,
    role: profile?.role || fallbackUser.role,
    status: profile?.status || 'Active',
    phone: profile?.phone || '',
    gender: profile?.gender || '',
    dateOfBirth: profile?.date_of_birth || '',
    stateOfOrigin: profile?.state || '',
    avatarUrl: profile?.avatar_url || '',
    teacherSignatureUrl: profile?.teacher_signature_url || '',
    admissionNumber: profile?.admission_number || '',
    className: profile?.class_name || '',
    linkedStudentAdmissionNumbers: profile?.linked_student_admission_numbers || (
      profile?.linked_student_admission_number ? [profile.linked_student_admission_number] : []
    ),
    classParentsUnavailable,
    teacherProfile: profile?.role === 'teacher' ? {
      id: authUser.id,
      authUid: authUser.id,
      teacherType: profile?.teacher_type || 'class',
      classIds: profile.class_ids || [],
      subject: profile?.teacher_subject || '',
      subjects: profile?.teacher_subjects || [],
      studentIds: studentRecord ? [studentRecord.id] : [],
    } : undefined,
  };

  return { user, workspace };
}

export async function updateSchoolProfile(profile) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const authUser = sessionData.session?.user;
  if (!authUser) throw new Error('Sign in as a school administrator again.');

  const { data: profileRow, error: profileError } = await supabase
    .from('profiles')
    .select('school_id, role')
    .eq('id', authUser.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profileRow?.school_id || profileRow.role !== 'admin') {
    throw new Error('Only a school administrator can update the school profile.');
  }

  const schoolUpdate = {
    name: profile.schoolName.trim(),
    school_code: profile.schoolCode.trim().toUpperCase(),
    phone: profile.phone.trim(),
    address: profile.address.trim(),
    motto: profile.reportCardMotto?.trim() || profile.motto?.trim() || null,
    logo_url: profile.logoDataUri || null,
    updated_at: new Date().toISOString(),
  };
  if (!profile.adminSignatureUnavailable) {
    schoolUpdate.admin_signature_url = profile.adminSignatureUrl || null;
  }

  const { error } = await supabase
    .from('schools')
    .update(schoolUpdate)
    .eq('id', profileRow.school_id);
  if (error) throw error;
}

export async function saveSchoolWorkspace(workspace) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { error } = await supabase.rpc('save_my_school_workspace', { workspace_data: workspace });
  if (error) throw error;
}

export async function uploadEventFlyer(schoolId, file) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const extension = extensions[file?.type];
  if (!extension) throw new Error('Choose a JPEG, PNG, or WebP event flyer.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose an event flyer smaller than 5 MB.');

  const path = `${schoolId}/event-fliers/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('school-gallery').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return supabase.storage.from('school-gallery').getPublicUrl(path).data.publicUrl;
}

export async function listSchoolNotifications() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase
    .from('notifications')
    .select('id,title,message,notification_type,reference_type,reference_id,is_read,read_at,created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function listParentPaymentReceipts() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('get_my_parent_payment_receipts');
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') {
      throw new Error('Parent payment receipts are not available yet. Apply the parent payment receipts database migration and reload the schema cache.');
    }
    throw new Error(error.message || 'Could not load parent payment receipts.');
  }
  if (!Array.isArray(data)) throw new Error('The parent payment receipts service returned an invalid response.');
  return data;
}

export async function markSchoolNotificationRead(notificationId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId);
  if (error) throw error;
}

export async function invokeAiCompanion(body) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.functions.invoke('ai-companion', { body });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const responseBody = await context.clone().json().catch(() => null);
      throw new Error(responseBody?.error || responseBody?.message || `The AI Companion request failed (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not reach the AI Companion service.');
  }
  if (data?.error) throw new Error(String(data.error));
  if (!data || typeof data !== 'object') throw new Error('The AI Companion returned an invalid response.');
  return data;
}

export async function provisionSchoolMember(member) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await invokeProvisionSchoolMember(member);
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const body = await context.clone().json().catch(() => null);
      const message = body?.error || body?.message;
      if (message) throw new Error(String(message));
      throw new Error(`The member provisioning function returned HTTP ${context.status}.`);
    }

    const detail = context instanceof Error ? context.message : '';
    if (/failed to send a request|failed to fetch/i.test(error.message || '')) {
      throw new Error('Could not reach the provision-school-member Edge Function. Deploy it to this secure account service and check the network connection, function URL, and CORS settings.');
    }
    throw new Error(detail || error.message || 'Could not provision this school member.');
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.authUserId) throw new Error('The member provisioning function did not return an account ID.');
  return data;
}

export async function uploadSchoolAdminSignature(schoolId, file) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const extension = extensions[file?.type];
  if (!extension) throw new Error('Choose a JPEG, PNG, or WebP administrator signature.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose an administrator signature smaller than 5 MB.');

  const path = `${schoolId}/admin-signatures/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('teacher-avatars').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return supabase.storage.from('teacher-avatars').getPublicUrl(path).data.publicUrl;
}

export async function generateStudentLoginCredentials(admissionNumber) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await invokeProvisionSchoolMember({ action: 'generate_student_credentials', admissionNumber });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const body = await context.clone().json().catch(() => null);
      throw new Error(body?.error || body?.message || `Could not generate student login details (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not generate student login details.');
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.admissionNumber || !data?.temporaryPassword) {
    throw new Error('The student credential service did not return login details.');
  }
  return data;
}

export async function updateSchoolMember(member) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const { data: sessionData } = await supabase.auth.getSession();
    await queueSyncOperation({
      userId: sessionData.session?.user.id || member.authUid || member.memberId,
      entity: 'profile',
      payload: member,
    });
    return { updated: true, offline: true };
  }
  const { data, error } = await invokeProvisionSchoolMember({ action: 'update_member', ...member });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const body = await context.clone().json().catch(() => null);
      throw new Error(body?.error || body?.message || `Could not update the profile (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not update this profile.');
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.updated) throw new Error('The profile was not updated.');
  return data;
}

export async function deleteSchoolMember(member) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await invokeProvisionSchoolMember({ action: 'delete_member', ...member });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const body = await context.clone().json().catch(() => null);
      throw new Error(body?.error || body?.message || `Could not delete the school member (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not delete the school member.');
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.deleted) throw new Error('The school member was not deleted.');
}

async function invokeProvisionSchoolMember(body) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error('Your sign-in session has expired. Sign in again.');

  return supabase.functions.invoke('provision-school-member', {
    body,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export async function updateTeacherProfile(profile) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { error } = await supabase.rpc('update_my_teacher_profile', {
    full_name: profile.name,
    phone_number: profile.phone,
    avatar_url: profile.avatarUrl || null,
    teacher_signature_url: profile.teacherSignatureUrl || null,
  });
  if (error) throw new Error(error.message || 'Could not update your teacher profile.');
}

export async function uploadTeacherSignature(schoolId, userId, file) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const extension = extensions[file?.type];
  if (!extension) throw new Error('Choose a JPEG, PNG, or WebP teacher signature.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose a teacher signature smaller than 5 MB.');

  const path = `${schoolId}/${userId}/signatures/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('teacher-avatars').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return supabase.storage.from('teacher-avatars').getPublicUrl(path).data.publicUrl;
}

export async function uploadTeacherProfilePhoto(schoolId, userId, file) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  if (!extensions[file.type]) throw new Error('Choose a JPEG, PNG, or WebP profile picture.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose a profile picture smaller than 5 MB.');

  const path = `${schoolId}/${userId}/${crypto.randomUUID()}.${extensions[file.type]}`;
  const { error } = await supabase.storage.from('teacher-avatars').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) {
    if (/bucket not found/i.test(error.message || '')) {
      throw new Error('The teacher-avatars storage bucket is missing. Apply the teacher profile photo database migration, then try again.');
    }
    throw new Error(error.message || 'Could not upload your profile picture.');
  }
  const { data } = supabase.storage.from('teacher-avatars').getPublicUrl(path);
  return data.publicUrl;
}

export const SCHOOL_GALLERY_CATEGORIES = ['Campus', 'Classrooms', 'Activities', 'Events', 'Other'];

const SCHOOL_GALLERY_BUCKET = 'school-gallery';

function withGalleryUrl(photo) {
  const { data } = supabase.storage.from(SCHOOL_GALLERY_BUCKET).getPublicUrl(photo.storage_path);
  return { ...photo, publicUrl: data.publicUrl };
}

export async function listSchoolGalleryPhotos(schoolId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);

  const { data, error } = await supabase.from('school_gallery')
    .select('id, school_id, storage_path, category, caption, created_at')
    .eq('school_id', schoolId)
    .order('created_at', { ascending: false });
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') {
      throw new Error('The school gallery database table is missing. Apply the pending school gallery database migration, then reload this page.');
    }
    throw new Error(error.message || 'Could not load school gallery photos.');
  }
  return (data || []).map(withGalleryUrl);
}

export async function uploadSchoolGalleryPhoto(schoolId, file, category, caption) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  if (!SCHOOL_GALLERY_CATEGORIES.includes(category)) throw new Error('Choose a valid photo category.');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP image.');
  }
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose an image smaller than 10 MB.');

  const extension = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const storagePath = `${schoolId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from(SCHOOL_GALLERY_BUCKET)
    .upload(storagePath, file, { contentType: file.type, upsert: false });
  if (uploadError) {
    if (/bucket not found/i.test(uploadError.message)) {
      throw new Error('The school-gallery storage bucket is missing. Apply the pending school gallery database migration, then try again.');
    }
    throw uploadError;
  }

  const { data, error: insertError } = await supabase.from('school_gallery').insert({
    school_id: schoolId,
    storage_path: storagePath,
    category,
    caption: String(caption || '').trim(),
  }).select('id, school_id, storage_path, category, caption, created_at').single();
  if (insertError) {
    const { error: cleanupError } = await supabase.storage.from(SCHOOL_GALLERY_BUCKET).remove([storagePath]);
    if (cleanupError) {
      throw new Error(`Could not save this gallery photo (${insertError.message}); cleanup also failed (${cleanupError.message}).`);
    }
    throw insertError;
  }
  return withGalleryUrl(data);
}

export async function deleteSchoolGalleryPhoto(photo) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { error: storageError } = await supabase.storage.from(SCHOOL_GALLERY_BUCKET).remove([photo.storage_path]);
  if (storageError) {
    if (/bucket not found/i.test(storageError.message)) {
      throw new Error('The school-gallery storage bucket is missing. Apply the pending school gallery database migration, then try again.');
    }
    throw storageError;
  }
  const { error: rowError } = await supabase.from('school_gallery')
    .delete()
    .eq('id', photo.id)
    .eq('school_id', photo.school_id);
  if (rowError) throw new Error(`The image file was removed, but its gallery record could not be deleted: ${rowError.message}`);
}

export async function listStudentResults() {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.from('student_results')
    .select('*')
    .order('class_name')
    .order('student_name')
    .order('subject');
  if (error) {
    if (['PGRST204', 'PGRST205', '42P01'].includes(error.code)) {
      throw new Error(`The student results database schema is missing or stale. Apply the results database migration and reload the schema cache. Details: ${error.message}`);
    }
    if (error.code === '42501') {
      throw new Error(`Your account does not have permission to view these results. Verify your school role and results access policies. Details: ${error.message}`);
    }
    throw new Error(`Could not load student results${error.code ? ` (${error.code})` : ''}. ${error.message || 'Please try again.'}`);
  }
  return data || [];
}

export async function countPendingStudentResults(schoolId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);

  const { count, error } = await supabase.from('student_results')
    .select('id', { count: 'exact', head: true })
    .eq('school_id', schoolId)
    .eq('status', 'pending_approval');
  if (error) {
    throw new Error(`Could not count results awaiting approval${error.code ? ` (${error.code})` : ''}. ${error.message || 'Please try again.'}`);
  }
  return count || 0;
}

export async function getStudentReportClassAverage(studentId, term, session) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.rpc('get_student_report_class_average', {
    target_student_id: studentId,
    target_term: term,
    target_session: session,
  });
  if (error) {
    throw new Error(`Could not load the report card class average${error.code ? ` (${error.code})` : ''}. ${error.message || 'Please try again.'}`);
  }
  return data === null ? null : Number(data);
}

export async function saveStudentResults(results) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  if (!results.length) throw new Error('Enter at least one student result.');
  results.forEach((result) => assertSchoolUuid(result.school_id));
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await queueSyncOperation({
      userId: results[0].created_by,
      entity: 'student-results',
      payload: results,
    });
    return;
  }

  const { error } = await supabase.from('student_results').upsert(results, {
    onConflict: 'school_id,student_id,subject,term,session',
  });
  if (error) {
    if (['PGRST204', 'PGRST205', '42P01'].includes(error.code)) {
      throw new Error(`The student results database schema is missing or stale. Apply the results database migration and reload the schema cache. Details: ${error.message}`);
    }
    if (error.code === '42501') {
      throw new Error(`Only class teachers assigned to the student's class can submit results. The database rejected this request. Details: ${error.message}`);
    }
    throw new Error(`Could not save student results${error.code ? ` (${error.code})` : ''}. ${error.message || 'Please try again.'}`);
  }
}

export async function publishClassStudentResults(classId, term, session, principalRemarks) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.rpc('publish_class_student_results', {
    target_class_id: classId,
    target_term: term,
    target_session: session,
    student_remarks: principalRemarks,
  });
  if (error) throw error;
  return Number(data) || 0;
}

export async function listStudentDemoAccess(user) {
  if (!supabase) return { grants: readLocalDemoAccess(user), localOnly: true };

  const { data, error } = await supabase.rpc('get_my_demo_access_grants');
  if (error) {
    if (isMissingDemoAccessSchema(error)) return { grants: readLocalDemoAccess(user), localOnly: true };
    throw new Error(error.message || 'Could not load student access status.');
  }
  return { grants: Array.isArray(data) ? data : [], localOnly: false };
}

export async function listMyPaidAccessGrants() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('get_my_paid_access_grants');
  if (error) throw new Error(error.message || 'Could not load paid student access.');
  if (!Array.isArray(data)) throw new Error('The paid access service returned an invalid response.');
  return data;
}

export async function listMyPublishedResultScopes() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('get_my_published_result_scopes');
  if (error) throw new Error(error.message || 'Could not load released result periods.');
  if (!Array.isArray(data)) throw new Error('The released result periods response was invalid.');
  return data;
}

async function invokeStudentAccessPayment(body) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.functions.invoke('student-access-payments', { body });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const responseBody = await context.clone().json().catch(() => null);
      throw new Error(responseBody?.error || responseBody?.message || `The payment request failed (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not reach the Paystack payment service.');
  }
  if (data?.error) throw new Error(String(data.error));
  if (!data || typeof data !== 'object') throw new Error('The payment service returned an invalid response.');
  return data;
}

export async function initializeStudentAccessPayment(feature, studentAdmissionNumber, term, session) {
  return invokeStudentAccessPayment({
    action: 'initialize',
    feature,
    studentAdmissionNumber,
    term,
    session,
  });
}

export async function verifyStudentAccessPayment(reference) {
  return invokeStudentAccessPayment({ action: 'verify', reference });
}

async function invokeSchoolPaystackSetup(body) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.functions.invoke('school-paystack-setup', { body });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const responseBody = await context.clone().json().catch(() => null);
      throw new Error(responseBody?.error || responseBody?.message || `The Paystack setup request failed (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not reach the Paystack setup service.');
  }
  if (data?.error) throw new Error(String(data.error));
  if (!data || typeof data !== 'object') throw new Error('The Paystack setup service returned an invalid response.');
  return data;
}

export async function listSchoolPaystackBanks() {
  const data = await invokeSchoolPaystackSetup({ action: 'banks' });
  if (!Array.isArray(data.banks)) throw new Error('The Paystack service returned an invalid bank list.');
  return data.banks.filter((bank) => bank && typeof bank.name === 'string' && typeof bank.code === 'string');
}

export async function verifySchoolPaystackBankAccount(bankCode, accountNumber) {
  const data = await invokeSchoolPaystackSetup({ action: 'verify', bankCode, accountNumber });
  if (typeof data.accountName !== 'string' || typeof data.bankName !== 'string') {
    throw new Error('The Paystack service could not verify this bank account.');
  }
  return data;
}

export async function createSchoolPaystackSubaccount(bankCode, accountNumber) {
  const data = await invokeSchoolPaystackSetup({ action: 'create', bankCode, accountNumber });
  if (typeof data.subaccountCode !== 'string' || !/^ACCT_[A-Za-z0-9]+$/.test(data.subaccountCode)) {
    throw new Error('The Paystack service did not return a valid school subaccount code.');
  }
  return data;
}

export async function getSchoolPaystackAccount(schoolId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const { data, error } = await supabase
    .from('school_paystack_accounts')
    .select('school_id,subaccount_code,status,settlement_bank_name,account_name,account_number_last4,updated_at')
    .eq('school_id', schoolId)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Could not load the school Paystack account.');
  return data;
}

export function subscribeToSchoolFinanceUpdates({ schoolId, parentId, onChange, onStatus }) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const ownershipFilter = parentId ? `parent_id=eq.${parentId}` : `school_id=eq.${schoolId}`;
  let channel = supabase.channel(`school-fees-${schoolId}-${parentId || 'admin'}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'school_fee_invoices',
      filter: ownershipFilter,
    }, onChange)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'school_fee_invoice_items',
      filter: `school_id=eq.${schoolId}`,
    }, onChange)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'school_fee_invoice_payments',
      filter: ownershipFilter,
    }, onChange);
  if (!parentId) {
    channel = channel
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'school_fee_schedules',
        filter: `school_id=eq.${schoolId}`,
      }, onChange)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'school_paystack_accounts',
        filter: `school_id=eq.${schoolId}`,
      }, onChange);
  }
  channel.subscribe((status) => onStatus?.(status));
  return () => { void supabase.removeChannel(channel); };
}

export function subscribeToSchoolPaystackAccount(schoolId, onChange, onStatus) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schoolId);
  const channel = supabase
    .channel(`school-paystack-account-${schoolId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'school_paystack_accounts',
      filter: `school_id=eq.${schoolId}`,
    }, onChange)
    .subscribe((status) => onStatus?.(status));
  return () => { void supabase.removeChannel(channel); };
}

export async function listSchoolFeeSchedules() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase
    .from('school_fee_schedules')
    .select('id,fee_name,class_name,session,term,amount,created_at')
    .order('session', { ascending: false })
    .order('term')
    .order('fee_name');
  if (error) throw new Error(error.message || 'Could not load school fee schedules.');
  return data || [];
}

export async function createSchoolFeeSchedule(schedule) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  assertSchoolUuid(schedule.schoolId);
  const { error } = await supabase.from('school_fee_schedules').insert({
    school_id: schedule.schoolId,
    fee_name: schedule.feeName,
    class_name: schedule.className,
    session: schedule.session,
    term: schedule.term,
    amount: schedule.amount,
    created_by: schedule.createdBy,
  });
  if (error) {
    if (error.code === '23505') {
      throw new Error('A fee with this name is already set for that class, term, and session.');
    }
    throw new Error(error.message || 'Could not save the school fee.');
  }
}

export async function deleteSchoolFeeSchedule(scheduleId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { error } = await supabase.from('school_fee_schedules').delete().eq('id', scheduleId);
  if (error) throw new Error(error.message || 'Could not remove the school fee.');
}

export async function generateSchoolFeeInvoice(parentId, session, term) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('generate_school_fee_invoice', {
    target_parent_id: parentId,
    target_session: session,
    target_term: term,
  });
  if (error) {
    if (/No configured fees apply/i.test(error.message || '')) {
      throw new Error("No fee schedule matches the selected parent's active linked students. Add fees for their classes using the same term and session, and confirm the students are linked to this parent.");
    }
    throw new Error(error.message || 'Could not create the parent invoice.');
  }
  if (typeof data !== 'string') throw new Error('The invoice service returned an invalid invoice.');
  return data;
}

export async function listSchoolFeeInvoices() {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('list_school_fee_invoices');
  if (error) throw new Error(error.message || 'Could not load school fee invoices.');
  if (!Array.isArray(data)) throw new Error('The invoice service returned an invalid response.');
  return data;
}

export async function recordSchoolFeeInvoicePayment(invoiceId, amount, method) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.rpc('record_school_fee_invoice_payment', {
    target_invoice_id: invoiceId,
    target_amount: amount,
    target_method: method,
  });
  if (error) throw new Error(error.message || 'Could not record the invoice payment.');
  if (typeof data !== 'string') throw new Error('The payment service did not return a receipt number.');
  return data;
}

async function invokeSchoolInvoicePayment(body) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const { data, error } = await supabase.functions.invoke('school-invoice-payments', { body });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const responseBody = await context.clone().json().catch(() => null);
      throw new Error(responseBody?.error || responseBody?.message || `The payment request failed (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not reach the school invoice payment service.');
  }
  if (data?.error) throw new Error(String(data.error));
  if (!data || typeof data !== 'object') throw new Error('The invoice payment service returned an invalid response.');
  return data;
}

export async function initializeSchoolFeeInvoicePayment(invoiceId, amount) {
  return invokeSchoolInvoicePayment({ action: 'initialize', invoiceId, amount });
}

export async function verifySchoolFeeInvoicePayment(reference) {
  return invokeSchoolInvoicePayment({ action: 'verify', reference });
}

export async function recordParentStudentIdCardView(studentAdmissionNumber) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  const admissionNumber = String(studentAdmissionNumber || '').trim().toUpperCase();
  if (!admissionNumber) throw new Error('A student admission number is required to record the parent ID-card view.');

  const { data, error } = await supabase.rpc('record_parent_student_id_card_view', {
    target_student_admission: admissionNumber,
  });
  if (error) throw new Error(error.message || 'Could not record the parent ID-card view.');
  return data;
}

export async function getSchoolStudentIdCardViewStatus() {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.rpc('get_school_student_id_card_view_status');
  if (error) throw new Error(error.message || 'Could not load student ID-card view status.');
  if (!Array.isArray(data)) throw new Error('The student ID-card view status response was incomplete.');
  return data;
}

export async function unlockStudentDemoAccess(user, feature, term, session, displayAmount, displayCurrency, targetStudentAdmission = '') {
  if (!['id_card', 'results'].includes(feature)) throw new Error('Choose a valid student access feature.');
  const scopeKey = feature === 'id_card'
    ? (user.role === 'parent' && targetStudentAdmission ? `admission:${targetStudentAdmission.toUpperCase()}` : 'student')
    : `${session}:${term}`;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const grant = {
      feature,
      scope_key: scopeKey,
      amount: Number(displayAmount) || 0,
      currency: displayCurrency || 'NGN',
      granted_at: new Date().toISOString(),
      mode: 'demo',
    };
    saveLocalDemoAccess(user, grant);
    return { grant, localOnly: true };
  }
  if (!supabase) {
    const grant = {
      feature,
      scope_key: scopeKey,
      amount: Number(displayAmount) || 0,
      currency: displayCurrency || 'NGN',
      granted_at: new Date().toISOString(),
      mode: 'demo',
    };
    saveLocalDemoAccess(user, grant);
    return { grant, localOnly: true };
  }

  const { data, error } = await supabase.rpc('demo_unlock_student_access', {
    target_feature: feature,
    target_term: term || null,
    target_session: session || null,
    target_student_admission: targetStudentAdmission || null,
  });
  if (error) {
    if (isMissingDemoAccessSchema(error)) {
      const grant = {
        feature,
        scope_key: scopeKey,
        amount: Number(displayAmount) || 0,
        currency: displayCurrency || 'NGN',
        granted_at: new Date().toISOString(),
        mode: 'demo',
      };
      saveLocalDemoAccess(user, grant);
      return { grant, localOnly: true };
    }
    throw new Error(error.message || 'Could not unlock demo access.');
  }
  return { grant: data, localOnly: false };
}

const localNotificationKey = (user) => `@edu-meet/notification-state/${user.schoolId}/${user.uid}`;

function readLocalNotificationStates(user) {
  try {
    return JSON.parse(localStorage.getItem(localNotificationKey(user)) || '{}');
  } catch (error) {
    throw new Error(`Could not read notification state: ${error instanceof Error ? error.message : 'local storage is unavailable.'}`);
  }
}

function writeLocalNotificationState(user, announcementId, value) {
  const states = readLocalNotificationStates(user);
  localStorage.setItem(localNotificationKey(user), JSON.stringify({
    ...states,
    [announcementId]: { ...(states[announcementId] || {}), ...value },
  }));
}

export async function listNotificationStates(user) {
  if (!supabase) {
    return { states: readLocalNotificationStates(user), localOnly: true };
  }

  const { data, error } = await supabase.from('school_notification_states')
    .select('announcement_id, read_at, deleted_at');
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') {
      return { states: readLocalNotificationStates(user), localOnly: true };
    }
    throw new Error(error.message || 'Could not load notification state.');
  }
  return {
    states: Object.fromEntries((data || []).map((item) => [item.announcement_id, {
      readAt: item.read_at,
      deletedAt: item.deleted_at,
    }])),
    localOnly: false,
  };
}

export async function updateNotificationState(user, announcementId, action) {
  if (!['read', 'delete'].includes(action)) throw new Error('Choose a valid notification action.');
  const updatedAt = new Date().toISOString();
  const stateField = action === 'read' ? 'readAt' : 'deletedAt';
  const value = { [stateField]: updatedAt };

  if (!supabase) {
    writeLocalNotificationState(user, announcementId, value);
    return true;
  }
  assertSchoolUuid(user.schoolId);

  const { data: existingState, error: stateError } = await supabase.from('school_notification_states')
    .select('read_at, deleted_at')
    .eq('announcement_id', announcementId)
    .maybeSingle();
  if (stateError) {
    if (stateError.code === 'PGRST205' || stateError.code === '42P01') {
      writeLocalNotificationState(user, announcementId, value);
      return true;
    }
    throw new Error(stateError.message || 'Could not update notification state.');
  }
  const { error } = await supabase.from('school_notification_states').upsert({
    school_id: user.schoolId,
    user_id: user.uid,
    announcement_id: announcementId,
    read_at: action === 'read' ? updatedAt : existingState?.read_at || null,
    deleted_at: action === 'delete' ? updatedAt : existingState?.deleted_at || null,
  }, { onConflict: 'user_id,announcement_id' });
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') {
      writeLocalNotificationState(user, announcementId, value);
      return true;
    }
    throw new Error(error.message || 'Could not update notification state.');
  }
  return false;
}

export async function submitCbtAttempt(examId, answers) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  let response;
  try {
    response = await supabase.rpc('submit_cbt_attempt', {
      exam_id: examId,
      answers,
    });
  } catch (error) {
    throw new Error(cbtRpcErrorMessage(error, 'The database could not submit this CBT exam.'));
  }
  const { data, error } = response;
  if (error) throw new Error(cbtRpcErrorMessage(error, 'The database could not submit this CBT exam.'));
  if (!data || typeof data !== 'object') {
    throw new Error('The CBT submission response was incomplete. Reload the page and check your results before submitting again.');
  }
  return data;
}

export async function startCbtAttempt(examId) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  let response;
  try {
    response = await supabase.rpc('start_cbt_attempt', {
      exam_id: examId,
    });
  } catch (error) {
    throw new Error(cbtRpcErrorMessage(error, 'The database could not start this CBT exam.'));
  }
  const { data, error } = response;
  if (error) throw new Error(cbtRpcErrorMessage(error, 'The database could not start this CBT exam.'));
  if (!data || typeof data.startedAt !== 'string' || typeof data.expiresAt !== 'string') {
    throw new Error('The CBT start response was incomplete. Reload the page and try again.');
  }
  return data;
}

export async function getMyCbtData() {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.rpc('get_my_cbt_data');
  if (error) throw error;
  if (!data || !Array.isArray(data.exams) || !Array.isArray(data.attempts)) {
    throw new Error('The CBT data response is incomplete. Reload the page or contact your administrator.');
  }
  return {
    exams: data.exams,
    attempts: data.attempts,
  };
}

export async function reviewCbtExam(examId, decision) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
  if (!['approved', 'rejected'].includes(decision)) throw new Error('Choose approve or reject for this CBT exam.');

  const { data, error } = await supabase.rpc('review_cbt_exam', {
    target_exam_id: examId,
    decision,
  });
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function.*review_cbt_exam/i.test(error.message || '')) {
      throw new Error('The CBT review function is missing from the database schema. Apply the latest Supabase migration with "supabase db push", then reload.');
    }
    throw new Error(error.message || 'The database could not review this CBT exam.');
  }
  if (!data || data.id !== examId || data.approvalStatus !== decision) {
    throw new Error('The administrator review was not confirmed. Refresh the CBT page before trying again.');
  }
  return data;
}
