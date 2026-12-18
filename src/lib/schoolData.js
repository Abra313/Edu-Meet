import { supabase } from './supabase.js';
import { queueSyncOperation } from './offline.js';

const emptyWorkspace = {
  profile: { schoolName: '', name: '', email: '', phone: '', address: '', session: '2026/2027', term: 'First term', currency: 'NGN' },
  students: [], staff: [], classes: [], attendance: [], classTimetable: [], scheduledAssessments: [],
  cbtExams: [], cbtAttempts: [], announcements: [], events: [], payments: [], feeCharges: [],
};

const localDemoAccessKey = (user) => `@edu-meet/demo-access/${user.schoolId}/${user.uid}`;
const isMissingDemoAccessSchema = (error) => ['PGRST202', 'PGRST205', '42P01'].includes(error?.code);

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

export async function loadSchoolContext(authUser) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const fallbackUser = {
    uid: authUser.id,
    id: authUser.id,
    name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'School user',
    email: authUser.email || '',
    schoolId: authUser.user_metadata?.school_id || 'local-school',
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

  const schoolId = profile?.school_id || authUser.user_metadata?.school_id || fallbackUser.schoolId;
  const { data: schoolRows = [], error: schoolError } = await supabase
    .from('schools')
    .select('name, school_code, phone, address, logo_url, motto')
    .eq('id', schoolId)
    .limit(1);
  if (schoolError && schoolError.code !== 'PGRST116') throw schoolError;
  const school = Array.isArray(schoolRows) && schoolRows.length ? schoolRows[0] : null;

  const { data: workspaceData, error: workspaceError } = await supabase.rpc('get_my_school_workspace');
  if (workspaceError && workspaceError.code !== 'PGRST116') throw workspaceError;

  const workspace = normalizeWorkspace(workspaceData && typeof workspaceData === 'object' ? workspaceData : null);
  workspace.profile = {
    ...workspace.profile,
    schoolName: school?.name || fallbackUser.schoolName,
    schoolCode: school?.school_code || workspace.profile.schoolCode || '',
    phone: school?.phone || workspace.profile.phone || '',
    address: school?.address || workspace.profile.address || '',
    logoDataUri: school?.logo_url || workspace.profile.logoDataUri || '',
    reportCardMotto: school?.motto || workspace.profile.reportCardMotto || '',
    name: profile?.full_name || fallbackUser.name,
    email: authUser.email || profile?.email || fallbackUser.email,
  };

  let studentRecord = profile?.role === 'student'
    ? workspace.students.find((student) => student.admissionNumber?.toUpperCase() === profile?.admission_number?.toUpperCase())
    : null;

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
  if (profile?.role === 'teacher') {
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
    schoolName: school?.name || fallbackUser.schoolName,
    role: profile?.role || fallbackUser.role,
    status: profile?.status || 'Active',
    phone: profile?.phone || '',
    gender: profile?.gender || '',
    dateOfBirth: profile?.date_of_birth || '',
    stateOfOrigin: profile?.state || '',
    avatarUrl: profile?.avatar_url || '',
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

  const { error } = await supabase
    .from('schools')
    .update({
      name: profile.schoolName.trim(),
      school_code: profile.schoolCode.trim().toUpperCase(),
      phone: profile.phone.trim(),
      address: profile.address.trim(),
      motto: profile.reportCardMotto?.trim() || profile.motto?.trim() || null,
      logo_url: profile.logoDataUri || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profileRow.school_id);
  if (error) throw error;
}

export async function saveSchoolWorkspace(workspace) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { error } = await supabase.rpc('save_my_school_workspace', { workspace_data: workspace });
  if (error) throw error;
}

export async function provisionSchoolMember(member) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { data, error } = await supabase.functions.invoke('provision-school-member', { body: member });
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
  const { data, error } = await supabase.functions.invoke('provision-school-member', {
    body: { action: 'update_member', ...member },
  });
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

  const { data, error } = await supabase.functions.invoke('provision-school-member', {
    body: { action: 'delete_member', ...member },
  });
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

export async function updateTeacherProfile(profile) {
  if (!supabase) throw new Error('Secure account storage is not configured.');

  const { error } = await supabase.rpc('update_my_teacher_profile', {
    full_name: profile.name,
    phone_number: profile.phone,
    avatar_url: profile.avatarUrl || null,
  });
  if (error) throw new Error(error.message || 'Could not update your teacher profile.');
}

export async function uploadTeacherProfilePhoto(schoolId, userId, file) {
  if (!supabase) throw new Error('Secure account storage is not configured.');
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

  const { data, error } = await supabase.rpc('submit_cbt_attempt', {
    exam_id: examId,
    answers,
  });
  if (error) throw error;
  return data;
}
