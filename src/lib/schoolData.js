import { supabase } from './supabase.js';

const emptyWorkspace = {
  profile: { schoolName: '', name: '', email: '', phone: '', address: '', session: '2026/2027', term: 'First term', currency: 'NGN' },
  students: [], staff: [], classes: [], attendance: [], classTimetable: [], scheduledAssessments: [],
  announcements: [], events: [], payments: [], feeCharges: [],
};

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
  if (!supabase) throw new Error('Supabase is not configured. Check your VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY settings.');

  const fallbackUser = {
    uid: authUser.id,
    id: authUser.id,
    name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'School user',
    email: authUser.email || '',
    schoolId: authUser.user_metadata?.school_id || 'local-school',
    schoolName: authUser.user_metadata?.school_name || 'Your school',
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
    .select('name')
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
    name: profile?.full_name || fallbackUser.name,
    email: authUser.email || profile?.email || fallbackUser.email,
  };

  const studentRecord = profile?.role === 'student'
    ? workspace.students.find((student) => student.admissionNumber?.toUpperCase() === profile?.admission_number?.toUpperCase())
    : null;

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
    admissionNumber: profile?.admission_number || '',
    className: profile?.class_name || '',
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

export async function saveSchoolWorkspace(workspace) {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { error } = await supabase.rpc('save_my_school_workspace', { workspace_data: workspace });
  if (error) throw error;
}

export async function provisionSchoolMember(member) {
  if (!supabase) throw new Error('Supabase is not configured.');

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
      throw new Error('Could not reach the provision-school-member Edge Function. Deploy it to this Supabase project and check the network connection, function URL, and CORS settings.');
    }
    throw new Error(detail || error.message || 'Could not provision this school member.');
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.authUserId) throw new Error('The member provisioning function did not return an account ID.');
  return data;
}

export async function resetStudentPassword(admissionNumber, password) {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data, error } = await supabase.functions.invoke('provision-school-member', {
    body: { action: 'reset_student_password', admissionNumber, password },
  });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const body = await context.clone().json().catch(() => null);
      throw new Error(body?.error || body?.message || `Could not reset the student password (HTTP ${context.status}).`);
    }
    throw new Error(error.message || 'Could not reset the student password.');
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.updated) throw new Error('The student password was not updated.');
}
