export function getCbtActivityIds(user, { exams = [], attempts = [] }) {
  if (!user?.uid) return [];
  const activityIds = [];
  const examById = new Map(exams.map((exam) => [exam.id, exam]));

  if (user.role === 'admin') {
    exams.forEach((exam) => {
      if (exam.submittedAt) activityIds.push(`exam-submitted:${exam.id}:${exam.submittedAt}`);
    });
    attempts.forEach((attempt) => {
      activityIds.push(`attempt-submitted:${attempt.id || `${attempt.exam_id}:${attempt.student_id}:${attempt.submitted_at}`}`);
    });
  } else if (user.role === 'teacher') {
    exams.filter((exam) => exam.createdBy === user.uid).forEach((exam) => {
      if (exam.reviewedAt) activityIds.push(`exam-reviewed:${exam.id}:${exam.reviewedAt}:${exam.approvalStatus}`);
    });
    const assignedClassIds = new Set(user.teacherProfile?.classIds || user.classIds || []);
    attempts.forEach((attempt) => {
      const exam = examById.get(attempt.exam_id);
      if (exam && assignedClassIds.has(exam.classId)) {
        activityIds.push(`attempt-submitted:${attempt.id || `${attempt.exam_id}:${attempt.student_id}:${attempt.submitted_at}`}`);
      }
    });
  } else if (user.role === 'student') {
    exams.filter((exam) => exam.approvalStatus === 'approved' && exam.reviewedAt).forEach((exam) => {
      activityIds.push(`exam-approved:${exam.id}:${exam.reviewedAt}`);
    });
  }

  return activityIds;
}
