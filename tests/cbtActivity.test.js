import assert from 'node:assert/strict';
import test from 'node:test';
import { getCbtActivityIds } from '../src/lib/cbtActivity.js';

const exams = [
  { id: 'pending', createdBy: 'teacher-1', classId: 'class-1', submittedAt: '2026-12-28T10:00:00Z', approvalStatus: 'pending' },
  { id: 'approved', createdBy: 'teacher-2', classId: 'class-1', submittedAt: '2026-12-27T10:00:00Z', reviewedAt: '2026-12-28T11:00:00Z', approvalStatus: 'approved' },
  { id: 'teacher-reviewed', createdBy: 'teacher-1', classId: 'class-2', submittedAt: '2026-12-26T10:00:00Z', reviewedAt: '2026-12-28T13:00:00Z', approvalStatus: 'rejected' },
];
const attempts = [
  { id: 'attempt-1', exam_id: 'approved', student_id: 'student-1', submitted_at: '2026-12-28T12:00:00Z' },
];

test('admin activity includes teacher submissions and student attempts', () => {
  assert.deepEqual(getCbtActivityIds({ uid: 'admin-1', role: 'admin' }, { exams, attempts }), [
    'exam-submitted:pending:2026-12-28T10:00:00Z',
    'exam-submitted:approved:2026-12-27T10:00:00Z',
    'exam-submitted:teacher-reviewed:2026-12-26T10:00:00Z',
    'attempt-submitted:attempt-1',
  ]);
});

test('teacher activity includes their exam review and attempts in assigned classes', () => {
  assert.deepEqual(getCbtActivityIds({
    uid: 'teacher-1',
    role: 'teacher',
    teacherProfile: { classIds: ['class-1'] },
  }, { exams, attempts }), [
    'exam-reviewed:teacher-reviewed:2026-12-28T13:00:00Z:rejected',
    'attempt-submitted:attempt-1',
  ]);
});

test('student activity includes newly approved exams only', () => {
  assert.deepEqual(getCbtActivityIds({ uid: 'student-1', role: 'student' }, { exams, attempts }), [
    'exam-approved:approved:2026-12-28T11:00:00Z',
  ]);
});
