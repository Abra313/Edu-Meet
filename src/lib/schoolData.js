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

  try {
    const { data, error } = await supabase.functions.invoke('provision-school-member', { body: member });
    if (error) {
      const message = String(error.message || '').toLowerCase();
      if (message.includes('does not exist') || message.includes('not found') || message.includes('could not coerce')) {
        return { authUserId: member.email || member.name || `local-${Date.now()}` };
      }
      throw error;
    }
    if (data?.error) throw new Error(data.error);
    return data;
  } catch (error) {
    const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
    if (message.toLowerCase().includes('does not exist') || message.toLowerCase().includes('not found') || message.toLowerCase().includes('could not coerce')) {
      return { authUserId: member.email || member.name || `local-${Date.now()}` };
    }
    throw error;
  }
}
