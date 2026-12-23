import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json' };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: jsonHeaders });

async function studentEmail(schoolId: string, admissionNumber: string) {
  const input = new TextEncoder().encode(`${schoolId}:${admissionNumber}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  const suffix = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `student-${suffix}@students.edu-meet.local`;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: 'Supabase function is not configured.' }, 500);
  }
  if (!accessToken) return response({ error: 'No sign-in token reached the school-member service. Refresh the page and sign in again.' }, 401);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !authData.user) return response({ error: 'Your sign-in session is invalid or expired. Sign in again.' }, 401);

  const { data: adminProfile, error: profileError } = await adminClient
    .from('profiles')
    .select('school_id, role, class_ids, teacher_type')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (profileError) return response({ error: profileError.message }, 500);
  if (!adminProfile?.school_id) return response({ error: 'You do not belong to a school.' }, 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return response({ error: 'Invalid request body.' }, 400); }
  const isAdmin = adminProfile.role === 'admin';
  const isClassTeacher = adminProfile.role === 'teacher' && adminProfile.teacher_type === 'class';
  if (body.action === 'generate_student_credentials') {
    if (adminProfile.role !== 'parent') {
      return response({ error: 'Only a parent can request login details for a linked child.' }, 403);
    }

    const admissionNumber = String(body.admissionNumber || '').trim().toUpperCase();
    if (!admissionNumber) return response({ error: 'Choose a linked student.' }, 400);
    const { data: parentProfile, error: parentError } = await adminClient
      .from('profiles')
      .select('linked_student_admission_numbers, linked_student_admission_number')
      .eq('id', authData.user.id)
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (parentError) return response({ error: parentError.message }, 500);
    const linkedNumbers = new Set([
      ...(Array.isArray(parentProfile?.linked_student_admission_numbers) ? parentProfile.linked_student_admission_numbers : []),
      parentProfile?.linked_student_admission_number || '',
    ].map((number) => String(number).trim().toUpperCase()).filter(Boolean));
    if (!linkedNumbers.has(admissionNumber)) {
      return response({ error: 'You can request login details only for a linked child.' }, 403);
    }

    const { data: studentProfile, error: studentError } = await adminClient
      .from('profiles')
      .select('id, status')
      .eq('school_id', adminProfile.school_id)
      .eq('role', 'student')
      .eq('admission_number', admissionNumber)
      .maybeSingle();
    if (studentError) return response({ error: studentError.message }, 500);
    if (!studentProfile) return response({ error: 'This student was not found in your school.' }, 404);
    if (studentProfile.status !== 'Active') return response({ error: 'This student account is inactive.' }, 403);

    const { data: savedWorkspace, error: workspaceError } = await adminClient
      .from('school_workspaces')
      .select('data')
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (workspaceError) return response({ error: workspaceError.message }, 500);
    const idCardPrice = Number(savedWorkspace?.data?.profile?.idCardPrice ?? 0);
    if (!Number.isFinite(idCardPrice) || idCardPrice < 0) {
      return response({ error: 'The school ID-card price is not valid. Contact the school administrator.' }, 500);
    }
    if (idCardPrice > 0) {
      const { data: accessGrant, error: grantError } = await adminClient
        .from('school_demo_access_grants')
        .select('user_id')
        .eq('school_id', adminProfile.school_id)
        .eq('user_id', studentProfile.id)
        .eq('feature', 'id_card')
        .eq('scope_key', `admission:${admissionNumber}`)
        .eq('mode', 'demo')
        .maybeSingle();
      if (grantError) return response({ error: grantError.message }, 500);
      if (!accessGrant) return response({ error: 'Unlock this student’s ID card before requesting login details.' }, 403);
    }

    const temporaryPassword = Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) =>
      byte.toString(16).padStart(2, '0')).join('');
    const { error: passwordError } = await adminClient.auth.admin.updateUserById(studentProfile.id, {
      password: temporaryPassword,
    });
    if (passwordError) return response({ error: passwordError.message }, 400);
    return response({ admissionNumber, temporaryPassword, passwordReset: true });
  }

  if (body.action === 'delete_member') {
    if (adminProfile.role !== 'admin') return response({ error: 'Only school administrators can delete school members.' }, 403);
    const authUid = String(body.authUid || '');
    const memberId = String(body.memberId || '');
    const role = String(body.role || '');
    const isAdmin = adminProfile.role === 'admin';
    const isClassTeacher = adminProfile.role === 'teacher' && adminProfile.teacher_type === 'class';
    if (!isAdmin && !(role === 'student' && isClassTeacher)) {
      return response({ error: 'Only administrators and class teachers can manage student accounts.' }, 403);
    }
    if (!authUid || !memberId || !['teacher', 'parent', 'student'].includes(role)) {
      return response({ error: 'Choose a valid school member to delete.' }, 400);
    }

    const { data: targetProfile, error: targetError } = await adminClient
      .from('profiles')
      .select('id, role, email, admission_number')
      .eq('id', authUid)
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (targetError) return response({ error: targetError.message }, 500);
    if (!targetProfile || targetProfile.role !== role) {
      return response({ error: 'This member was not found in your school.' }, 404);
    }

    const { data: savedWorkspace, error: workspaceReadError } = await adminClient
      .from('school_workspaces')
      .select('data')
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (workspaceReadError) return response({ error: workspaceReadError.message }, 500);

    const previousWorkspace = savedWorkspace?.data;
    let updatedWorkspace = false;
    if (previousWorkspace && typeof previousWorkspace === 'object') {
      const collection = role === 'student' ? 'students' : 'staff';
      const records = Array.isArray(previousWorkspace[collection]) ? previousWorkspace[collection] as Record<string, unknown>[] : [];
      const admissionNumber = String(targetProfile.admission_number || '').toUpperCase();
      const retainedRecords = records.filter((item) => {
        if (item.authUid === authUid || item.id === memberId) return false;
        if (role === 'student' && String(item.admissionNumber || '').toUpperCase() === admissionNumber) return false;
        if (role !== 'student' && targetProfile.email && String(item.email || '').toLowerCase() === targetProfile.email.toLowerCase()) return false;
        return true;
      });
      const nextWorkspace = { ...previousWorkspace, [collection]: retainedRecords };
      if (role === 'student') {
        const removedStudent = records.find((item) => item.authUid === authUid || item.id === memberId
          || String(item.admissionNumber || '').toUpperCase() === admissionNumber);
        const studentId = String(removedStudent?.id || memberId);
        nextWorkspace.attendance = Array.isArray(previousWorkspace.attendance)
          ? previousWorkspace.attendance.filter((item: Record<string, unknown>) => item.studentId !== studentId)
          : [];
      } else {
        nextWorkspace.attendance = Array.isArray(previousWorkspace.attendance)
          ? previousWorkspace.attendance.filter((item: Record<string, unknown>) => item.staffId !== authUid)
          : [];
      }

      const { error: workspaceWriteError } = await adminClient.from('school_workspaces').upsert({
        school_id: adminProfile.school_id,
        data: nextWorkspace,
        updated_by: authData.user.id,
        updated_at: new Date().toISOString(),
      });
      if (workspaceWriteError) return response({ error: workspaceWriteError.message }, 500);
      updatedWorkspace = true;
    }

    const { error: deleteError } = await adminClient.auth.admin.deleteUser(authUid);
    if (deleteError) {
      if (updatedWorkspace) {
        const { error: rollbackError } = await adminClient.from('school_workspaces').upsert({
          school_id: adminProfile.school_id,
          data: previousWorkspace,
          updated_by: authData.user.id,
          updated_at: new Date().toISOString(),
        });
        if (rollbackError) {
          return response({ error: `Could not delete the member (${deleteError.message}) or restore the school register (${rollbackError.message}).` }, 500);
        }
      }
      return response({ error: deleteError.message }, 400);
    }
    return response({ deleted: true });
  }

  if (body.action === 'update_member') {
    const authUid = String(body.authUid || '');
    const memberId = String(body.memberId || '');
    const role = String(body.role || '');
    if (!authUid || !memberId || !['student', 'parent', 'teacher'].includes(role)) {
      return response({ error: 'Choose a valid member profile to update.' }, 400);
    }
    const { data: targetProfile, error: targetError } = await adminClient
      .from('profiles')
      .select('id, role, admission_number, class_name, avatar_url, staff_id, class_ids, teacher_type, teacher_subject, teacher_subjects')
      .eq('id', authUid)
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (targetError) return response({ error: targetError.message }, 500);
    if (!targetProfile || targetProfile.role !== role) return response({ error: 'This member was not found.' }, 404);

    if (!isAdmin && !(role === 'student' && isClassTeacher)) {
      if (adminProfile.role === 'student' && role === 'student' && authUid === authData.user.id) {
        // Student may edit only their own profile.
      } else if (adminProfile.role === 'parent' && role === 'student') {
        const linkedNumbers = Array.isArray(body.linkedStudentAdmissionNumbers)
          ? body.linkedStudentAdmissionNumbers.map((number) => String(number).trim().toUpperCase())
          : [];
        const targetAdmission = String(body.admissionNumber || targetProfile.admission_number || '').trim().toUpperCase();
        const requesterProfile = await adminClient.from('profiles')
          .select('linked_student_admission_numbers, linked_student_admission_number')
          .eq('id', authData.user.id)
          .maybeSingle();
        const parentLinks = new Set([
          ...((requesterProfile.data?.linked_student_admission_numbers || []) as string[]),
          String(requesterProfile.data?.linked_student_admission_number || ''),
        ].map((number) => String(number).trim().toUpperCase()).filter(Boolean));
        if (!parentLinks.has(targetAdmission)) {
          return response({ error: 'You can edit only your linked child profile.' }, 403);
        }
      } else if (adminProfile.role === 'parent' && role === 'parent' && authUid === authData.user.id) {
        // Parent may edit only their own profile.
      } else {
        return response({ error: 'Only administrators, class teachers, and linked account owners can edit profiles.' }, 403);
      }
    }

    if (role === 'student' && isClassTeacher) {
      const assignedClassIds = Array.isArray(adminProfile.class_ids) ? adminProfile.class_ids.map(String) : [];
      const className = String(body.className || targetProfile.class_name || '').toLowerCase();
      const { data: savedWorkspace, error: workspaceError } = await adminClient
        .from('school_workspaces')
        .select('data')
        .eq('school_id', adminProfile.school_id)
        .maybeSingle();
      if (workspaceError) return response({ error: workspaceError.message }, 500);
      const assignedClass = (savedWorkspace?.data?.classes || []).find((item: Record<string, unknown>) =>
        assignedClassIds.includes(String(item.id))
        && [item.name, item.track, item.arm].filter(Boolean).join(' ').trim().toLowerCase() === className
      );
      if (!assignedClass) return response({ error: 'A class teacher can only edit students in an assigned class.' }, 403);
    }

    const name = String(body.name || '').trim();
    if (!name) return response({ error: 'Name is required.' }, 400);
    const phone = String(body.phone || '').trim();
    const subjectList = Array.isArray(body.subjects)
      ? [...new Set(body.subjects.map((subject) => String(subject).trim()).filter(Boolean))]
      : [];
    const linkedNumbers = Array.isArray(body.linkedStudentAdmissionNumbers)
      ? [...new Set(body.linkedStudentAdmissionNumbers.map((number) => String(number).trim().toUpperCase()).filter(Boolean))]
      : [];
    const teacherType = String(body.teacherType || 'class') === 'subject' ? 'subject' : 'class';
    const classIds = Array.isArray(body.classIds)
      ? [...new Set(body.classIds.map((id) => String(id).trim()).filter(Boolean))]
      : [];
    const teacherSubjects = teacherType === 'subject' ? subjectList : [];
    let updatedAvatarUrl = String(body.avatarUrl || '');
    if (role === 'student' && updatedAvatarUrl.startsWith('data:image/')) {
      const match = updatedAvatarUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!match) return response({ error: 'Choose a valid JPEG, PNG, or WebP profile photo.' }, 400);
      const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
      if (bytes.length > 5 * 1024 * 1024) return response({ error: 'Choose a profile photo smaller than 5 MB.' }, 400);
      const extension = match[1] === 'image/png' ? 'png' : match[1] === 'image/webp' ? 'webp' : 'jpg';
      const storagePath = `${adminProfile.school_id}/${authUid}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await adminClient.storage.from('teacher-avatars').upload(storagePath, bytes, {
        contentType: match[1],
        upsert: false,
      });
      if (uploadError) return response({ error: 'Could not upload the profile photo. ' + uploadError.message }, 400);
      updatedAvatarUrl = adminClient.storage.from('teacher-avatars').getPublicUrl(storagePath).data.publicUrl;
    }
    const profileUpdate: Record<string, unknown> = {
      full_name: name,
      phone,
      avatar_url: role === 'student' ? updatedAvatarUrl : (targetProfile as Record<string, unknown>).avatar_url || '',
    };
    if (role === 'student') {
      if (!subjectList.length) return response({ error: 'Assign at least one subject to the student.' }, 400);
      if (!String(body.gender || '').trim()) return response({ error: 'Gender is required.' }, 400);
      if (!String(body.dateOfBirth || '').trim()) return response({ error: 'Date of birth is required.' }, 400);
      if (!String(body.stateOfOrigin || '').trim()) return response({ error: 'State of origin is required.' }, 400);
      if (!String(body.parentName || '').trim()) return response({ error: 'Parent or guardian name is required.' }, 400);
      if (!String(body.parentPhone || '').trim()) return response({ error: 'Parent or guardian phone number is required.' }, 400);
      profileUpdate.gender = String(body.gender).trim();
      profileUpdate.date_of_birth = String(body.dateOfBirth).trim();
      profileUpdate.state = String(body.stateOfOrigin).trim();
      profileUpdate.class_name = String(body.className || '').trim();
    } else if (role === 'parent') {
      if (!linkedNumbers.length) return response({ error: 'Assign at least one child to the parent.' }, 400);
      profileUpdate.linked_student_admission_numbers = linkedNumbers;
      profileUpdate.linked_student_admission_number = linkedNumbers[0];
    } else {
      if (!classIds.length) return response({ error: 'Assign the teacher to at least one class.' }, 400);
      if (teacherType === 'subject' && !teacherSubjects.length) {
        return response({ error: 'Choose at least one subject for this subject teacher.' }, 400);
      }
      const { data: schoolWorkspace, error: schoolWorkspaceError } = await adminClient
        .from('school_workspaces')
        .select('data')
        .eq('school_id', adminProfile.school_id)
        .maybeSingle();
      if (schoolWorkspaceError) return response({ error: schoolWorkspaceError.message }, 500);
      const schoolClassIds = new Set((schoolWorkspace?.data?.classes || []).map((schoolClass: Record<string, unknown>) => String(schoolClass.id)));
      if (classIds.some((id) => !schoolClassIds.has(id))) {
        return response({ error: 'Choose classes that belong to this school.' }, 400);
      }
      profileUpdate.class_ids = classIds;
      profileUpdate.teacher_type = teacherType;
      profileUpdate.teacher_subjects = teacherSubjects;
      profileUpdate.teacher_subject = teacherSubjects[0] || '';
    }

    const { error: updateError } = await adminClient.from('profiles').update(profileUpdate).eq('id', authUid).eq('school_id', adminProfile.school_id);
    if (updateError) return response({ error: updateError.message }, 400);

    const { data: savedWorkspace, error: workspaceReadError } = await adminClient
      .from('school_workspaces')
      .select('data')
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (workspaceReadError) return response({ error: workspaceReadError.message }, 500);
    const previousWorkspace = savedWorkspace?.data || {};
    const collection = role === 'student' ? 'students' : 'staff';
    const records = Array.isArray(previousWorkspace[collection]) ? previousWorkspace[collection] as Record<string, unknown>[] : [];
    const nextRecords = records.map((record) =>
      record.authUid === authUid || record.id === memberId
        ? {
          ...record,
          name,
          phone,
          avatarUrl: role === 'student' ? updatedAvatarUrl : String(record.avatarUrl || ''),
          ...(role === 'student' ? {
            gender: String(body.gender || ''),
            dateOfBirth: String(body.dateOfBirth || ''),
            stateOfOrigin: String(body.stateOfOrigin || ''),
            className: String(body.className || ''),
            subjects: subjectList,
            parentName: String(body.parentName || ''),
            parentPhone: String(body.parentPhone || ''),
          } : role === 'parent' ? {
            role: 'parent',
            studentAdmissionNumbers: linkedNumbers,
            studentAdmissionNumber: linkedNumbers[0],
          } : {
            role: 'teacher',
            teacherType,
            classIds,
            subjects: teacherSubjects,
            subject: teacherSubjects[0] || '',
            staffId: targetProfile.staff_id || record.staffId || '',
          }),
        }
        : record
    );
    const nextWorkspace = { ...previousWorkspace, [collection]: nextRecords };
    const { error: workspaceWriteError } = await adminClient.from('school_workspaces').upsert({
      school_id: adminProfile.school_id,
      data: nextWorkspace,
      updated_by: authData.user.id,
      updated_at: new Date().toISOString(),
    });
    if (workspaceWriteError) return response({ error: workspaceWriteError.message }, 500);
    return response({ updated: true });
  }

  const role = String(body.role || '');
  const name = String(body.name || '').trim();
  const password = String(body.password || '');
  let admissionNumber = String(body.admissionNumber || '').trim().toUpperCase();
  const email = String(body.email || '').trim().toLowerCase();
  const gender = String(body.gender || '').trim();
  const dateOfBirth = String(body.dateOfBirth || '').trim();
  const stateOfOrigin = String(body.stateOfOrigin || '').trim();
  const parentName = String(body.parentName || '').trim();
  const parentPhone = String(body.parentPhone || '').trim();
  const studentSubjects = Array.isArray(body.subjects)
    ? [...new Set(body.subjects.map((subject) => String(subject).trim()).filter(Boolean))]
    : [];
  const teacherSubjects = Array.isArray(body.subjects)
    ? [...new Set(body.subjects.map((subject) => String(subject).trim()).filter(Boolean))]
    : [];
  const linkedStudentAdmissionNumbers = Array.isArray(body.linkedStudentAdmissionNumbers)
    ? [...new Set(body.linkedStudentAdmissionNumbers.map((number) => String(number).trim().toUpperCase()).filter(Boolean))]
    : body.linkedStudentAdmissionNumber
      ? [String(body.linkedStudentAdmissionNumber).trim().toUpperCase()]
      : [];
  if (!['teacher', 'parent', 'student'].includes(role)) return response({ error: 'Unsupported school member role.' }, 400);
  if (!isAdmin && !(role === 'student' && isClassTeacher)) {
    return response({ error: 'Only school administrators can add staff and parents; class teachers may add students.' }, 403);
  }
  if (!name || password.length < 8) return response({ error: 'A full name and password of at least 8 characters are required.' }, 400);
  if (role === 'student' && !['Male', 'Female'].includes(gender)) return response({ error: 'Select the student gender.' }, 400);
  if (role === 'student' && !dateOfBirth) return response({ error: 'Enter the student date of birth.' }, 400);
  if (role === 'student' && !stateOfOrigin) return response({ error: 'Enter the student state of origin.' }, 400);
  if (role === 'student' && !parentName) return response({ error: 'Enter the parent or guardian name.' }, 400);
  if (role === 'student' && !parentPhone) return response({ error: 'Enter the parent or guardian phone number.' }, 400);
  if (role === 'student' && !studentSubjects.length) return response({ error: 'Assign at least one subject to the student.' }, 400);
  if (role !== 'student' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response({ error: 'Enter a valid email address.' }, 400);
  if (role === 'parent' && linkedStudentAdmissionNumbers.length === 0) return response({ error: 'Link at least one student to this parent account.' }, 400);

  if (role === 'student' && isClassTeacher) {
    const className = String(body.className || '').trim().toLowerCase();
    const assignedClassIds = Array.isArray(adminProfile.class_ids) ? adminProfile.class_ids.map(String) : [];
    const { data: savedWorkspace, error: workspaceError } = await adminClient
      .from('school_workspaces')
      .select('data')
      .eq('school_id', adminProfile.school_id)
      .maybeSingle();
    if (workspaceError) return response({ error: workspaceError.message }, 500);
    const workspaceClasses = savedWorkspace?.data?.classes || [];
    const assignedClass = workspaceClasses.find((item: Record<string, unknown>) =>
      assignedClassIds.includes(String(item.id))
      && [item.name, item.track, item.arm].filter(Boolean).join(' ').trim().toLowerCase() === className
    );
    if (!assignedClass) return response({ error: 'A class teacher can only add students to an assigned class.' }, 403);
  }

  const { data: school, error: schoolError } = await adminClient.from('schools').select('name').eq('id', adminProfile.school_id).maybeSingle();
  if (schoolError) {
    return response({ error: schoolError.message }, 500);
  }
  const staffId = role === 'teacher' ? String(body.staffId || '') : null;
  const teacherType = role === 'teacher' ? (String(body.teacherType || 'class') === 'subject' ? 'subject' : 'class') : null;
  const teacherSubject = role === 'teacher' ? (teacherSubjects[0] || String(body.subject || '').trim()) : '';
  const classIds = Array.isArray(body.classIds) ? body.classIds.map(String) : [];
  const workspaceRecord = body.workspaceRecord && typeof body.workspaceRecord === 'object'
    ? body.workspaceRecord as Record<string, unknown>
    : null;
  if (!workspaceRecord || typeof workspaceRecord.id !== 'string' || workspaceRecord.name !== name) {
    return response({ error: 'Member workspace record is invalid.' }, 400);
  }
  if (role === 'student') {
    const { data: generatedNumber, error: matricError } = await adminClient.rpc('generate_student_matric_number', {
      target_school_id: adminProfile.school_id,
    });
    if (matricError) return response({ error: matricError.message }, 400);
    admissionNumber = String(generatedNumber || '').trim().toUpperCase();
    if (!admissionNumber) return response({ error: 'Could not generate a matric number for this student.' }, 500);
  }
  if (role === 'teacher' && classIds.length === 0) return response({ error: 'Assign the teacher to at least one class.' }, 400);
  if (role === 'teacher' && teacherType === 'subject' && !teacherSubjects.length && !teacherSubject) return response({ error: 'Choose at least one subject for this subject teacher.' }, 400);
  if (role === 'parent' && linkedStudentAdmissionNumbers.length) {
    const { data: linkedStudents, error: linkedStudentsError } = await adminClient.from('profiles')
      .select('id')
      .eq('school_id', adminProfile.school_id)
      .eq('role', 'student')
      .in('admission_number', linkedStudentAdmissionNumbers);
    if (linkedStudentsError) return response({ error: linkedStudentsError.message }, 500);
    if ((linkedStudents || []).length !== linkedStudentAdmissionNumbers.length) {
      return response({ error: 'One or more selected students could not be found in this school register.' }, 400);
    }
  }

  const authEmail = role === 'student'
    ? await studentEmail(adminProfile.school_id, admissionNumber)
    : email;
  const { data: createdAuth, error: createError } = await adminClient.auth.admin.createUser({
    email: authEmail,
    password,
    email_confirm: true,
    user_metadata: { role, school_id: adminProfile.school_id },
  });
  if (createError || !createdAuth.user) return response({ error: createError?.message || 'Could not create the member account.' }, 400);

  let avatarUrl = '';
  if (role === 'student') {
    const avatarDataUri = String(body.avatarDataUri || '');
    if (!avatarDataUri && body.allowMissingStudentPhoto !== true) {
      await adminClient.auth.admin.deleteUser(createdAuth.user.id);
      return response({ error: 'Upload a profile photo for the student.' }, 400);
    }
    if (avatarDataUri) {
      const match = avatarDataUri.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!match) {
        await adminClient.auth.admin.deleteUser(createdAuth.user.id);
        return response({ error: 'Choose a valid JPEG, PNG, or WebP profile photo.' }, 400);
      }
      const mimeType = match[1];
      const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
      if (bytes.length > 5 * 1024 * 1024) {
        await adminClient.auth.admin.deleteUser(createdAuth.user.id);
        return response({ error: 'Choose a student profile photo smaller than 5 MB.' }, 400);
      }
      const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
      const storagePath = `${adminProfile.school_id}/${createdAuth.user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await adminClient.storage.from('teacher-avatars').upload(storagePath, bytes, {
        contentType: mimeType,
        upsert: false,
      });
      if (uploadError) {
        await adminClient.auth.admin.deleteUser(createdAuth.user.id);
        return response({ error: 'Could not upload the student profile photo. ' + uploadError.message }, 400);
      }
      const { data: publicUrl } = adminClient.storage.from('teacher-avatars').getPublicUrl(storagePath);
      avatarUrl = publicUrl.publicUrl;
    }
  }

  const profile = {
    id: createdAuth.user.id,
    school_id: adminProfile.school_id,
    role,
    full_name: name,
    email: authEmail,
    phone: String(body.phone || ''),
    avatar_url: role === 'student' ? avatarUrl || null : null,
    staff_id: staffId,
    admission_number: role === 'student' ? admissionNumber : null,
    gender: role === 'student' ? gender : null,
    date_of_birth: role === 'student' ? dateOfBirth : null,
    state: role === 'student' ? stateOfOrigin : null,
    class_name: String(body.className || ''),
    class_ids: classIds,
    teacher_type: role === 'teacher' ? teacherType : null,
    teacher_subject: role === 'teacher' ? teacherSubject : '',
    teacher_subjects: role === 'teacher' && teacherType === 'subject' ? [...new Set([...teacherSubjects, teacherSubject].filter(Boolean))] : [],
    linked_student_admission_number: role === 'parent' ? (linkedStudentAdmissionNumbers[0] || '') : '',
    linked_student_admission_numbers: role === 'parent' ? linkedStudentAdmissionNumbers : [],
  };
  const { error: insertError } = await adminClient.from('profiles').insert(profile);
  if (insertError) {
    await adminClient.auth.admin.deleteUser(createdAuth.user.id);
    return response({ error: insertError.message }, 400);
  }

  const collection = role === 'student' ? 'students' : 'staff';
  const { data: savedWorkspace, error: workspaceReadError } = await adminClient
    .from('school_workspaces')
    .select('data')
    .eq('school_id', adminProfile.school_id)
    .maybeSingle();
  if (workspaceReadError) {
    await adminClient.auth.admin.deleteUser(createdAuth.user.id);
    return response({ error: workspaceReadError.message }, 500);
  }

  const nextWorkspace = savedWorkspace?.data || {
    profile: { schoolName: school?.name || 'Your school', session: '2026/2027', term: 'First term', currency: 'NGN' },
    students: [], staff: [], classes: [], attendance: [], classTimetable: [], scheduledAssessments: [],
    announcements: [], events: [], payments: [], feeCharges: [],
  };
  const record = {
    ...workspaceRecord,
    id: workspaceRecord.id,
    ...(role === 'student' ? { admissionNumber } : {}),
    authUid: createdAuth.user.id,
    email: role === 'student' ? '' : email,
    avatarUrl: role === 'student' ? avatarUrl : '',
    staffId,
    status: 'Active',
  };
  const records = Array.isArray(nextWorkspace[collection]) ? nextWorkspace[collection] as Record<string, unknown>[] : [];
  nextWorkspace[collection] = [...records.filter((item) => item.id !== record.id), record];
  const { error: workspaceWriteError } = await adminClient.from('school_workspaces').upsert({
    school_id: adminProfile.school_id,
    data: nextWorkspace,
    updated_by: authData.user.id,
    updated_at: new Date().toISOString(),
  });
  if (workspaceWriteError) {
    await adminClient.auth.admin.deleteUser(createdAuth.user.id);
    return response({ error: workspaceWriteError.message }, 500);
  }

  return response({
    authUserId: createdAuth.user.id,
    email: authEmail,
    role,
    schoolName: school?.name || 'Your school',
    avatarUrl,
    staffId,
    ...(role === 'student' ? { admissionNumber } : {}),
  });
});
