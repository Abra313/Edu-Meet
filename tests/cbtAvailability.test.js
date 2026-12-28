import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCbtAvailabilityEndAt,
  createCbtScheduledStartAt,
  getCbtExamAvailability,
  validateCbtExamDates,
  validateCbtExamDuration,
} from '../src/lib/cbtAvailability.js';

test('exam is available on both boundary dates', () => {
  assert.equal(getCbtExamAvailability({ startDate: '2026-12-27', endDate: '2026-12-29' }, '2026-12-27'), 'open');
  assert.equal(getCbtExamAvailability({ startDate: '2026-12-27', endDate: '2026-12-29' }, '2026-12-29'), 'open');
});

test('exam is unavailable before its start and after its end', () => {
  const exam = { startDate: '2026-12-27', endDate: '2026-12-29' };
  assert.equal(getCbtExamAvailability(exam, '2026-12-26'), 'upcoming');
  assert.equal(getCbtExamAvailability(exam, '2026-12-30'), 'closed');
});

test('validates date values and requires end date on or after start date', () => {
  assert.doesNotThrow(() => validateCbtExamDates('2026-12-27', '2026-12-27'));
  assert.throws(() => validateCbtExamDates('2026-12-30', '2026-12-29'), /on or after/);
  assert.throws(() => validateCbtExamDates('2026-02-30', '2026-03-01'), /valid start date and end date/);
});

test('requires students to wait until the scheduled start time', () => {
  const exam = { startDate: '2026-12-27', endDate: '2026-12-29', startAt: '2026-12-27T10:00:00.000Z' };
  assert.equal(getCbtExamAvailability(exam, new Date('2026-12-27T09:59:00.000Z')), 'upcoming');
  assert.equal(getCbtExamAvailability(exam, new Date('2026-12-27T10:00:00.000Z')), 'open');
});

test('closes a timestamp-window exam at the end of its final local date', () => {
  const exam = {
    startDate: '2026-12-27',
    endDate: '2026-12-29',
    startAt: '2026-12-27T10:00:00.000Z',
    endAt: '2026-12-30T00:59:59.999Z',
  };
  assert.equal(getCbtExamAvailability(exam, new Date('2026-12-30T00:59:59.999Z')), 'open');
  assert.equal(getCbtExamAvailability(exam, new Date('2026-12-30T01:00:00.000Z')), 'closed');
  assert.equal(typeof createCbtAvailabilityEndAt('2026-12-29'), 'string');
});

test('builds a local scheduled start and validates a positive integer duration', () => {
  assert.equal(
    new Date(createCbtScheduledStartAt('2026-12-27', '10:30')).getMinutes(),
    30,
  );
  assert.doesNotThrow(() => validateCbtExamDuration('60'));
  assert.throws(() => validateCbtExamDuration('0'), /at least 1 minute/);
  assert.throws(() => validateCbtExamDuration('10.5'), /at least 1 minute/);
  assert.throws(() => createCbtScheduledStartAt('2026-12-27', '24:00'), /valid CBT exam start date and time/);
});
