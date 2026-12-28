function isDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateCbtExamDates(startDate, endDate) {
  if (!isDateOnly(startDate) || !isDateOnly(endDate)) {
    throw new Error('Choose a valid start date and end date for the CBT exam.');
  }
  if (endDate < startDate) {
    throw new Error('The exam end date must be on or after its start date.');
  }
}

export function createCbtScheduledStartAt(startDate, startTime) {
  if (!isDateOnly(startDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime || '')) {
    throw new Error('Choose a valid CBT exam start date and time.');
  }
  const scheduledStart = new Date(`${startDate}T${startTime}:00`);
  if (Number.isNaN(scheduledStart.getTime())
    || scheduledStart.getFullYear() !== Number(startDate.slice(0, 4))
    || scheduledStart.getMonth() + 1 !== Number(startDate.slice(5, 7))
    || scheduledStart.getDate() !== Number(startDate.slice(8, 10))
    || scheduledStart.getHours() !== Number(startTime.slice(0, 2))
    || scheduledStart.getMinutes() !== Number(startTime.slice(3, 5))) {
    throw new Error('The selected CBT exam start time is not valid in your local time zone.');
  }
  return scheduledStart.toISOString();
}

export function createCbtAvailabilityEndAt(endDate) {
  if (!isDateOnly(endDate)) {
    throw new Error('Choose a valid last available date for the CBT exam.');
  }
  const scheduledEnd = new Date(`${endDate}T23:59:59.999`);
  if (Number.isNaN(scheduledEnd.getTime())
    || scheduledEnd.getFullYear() !== Number(endDate.slice(0, 4))
    || scheduledEnd.getMonth() + 1 !== Number(endDate.slice(5, 7))
    || scheduledEnd.getDate() !== Number(endDate.slice(8, 10))) {
    throw new Error('The selected CBT exam end date is not valid in your local time zone.');
  }
  return scheduledEnd.toISOString();
}

export function validateCbtExamDuration(durationMinutes) {
  const duration = Number(durationMinutes);
  if (!Number.isSafeInteger(duration) || duration < 1 || duration > 2147483647) {
    throw new Error('Enter a CBT exam duration of at least 1 minute.');
  }
}

export function getCbtExamAvailability(exam, now = new Date()) {
  const currentDate = typeof now === 'string' ? now : now.toISOString().slice(0, 10);
  const hasTimestampWindow = Boolean(exam.startAt && exam.endAt && typeof now !== 'string');
  if (!hasTimestampWindow && exam.startDate && currentDate < exam.startDate) return 'upcoming';
  if (!hasTimestampWindow && exam.endDate && currentDate > exam.endDate) return 'closed';
  if (exam.startAt && typeof now !== 'string' && now.getTime() < new Date(exam.startAt).getTime()) return 'upcoming';
  if (exam.endAt && typeof now !== 'string' && now.getTime() > new Date(exam.endAt).getTime()) return 'closed';
  return 'open';
}
