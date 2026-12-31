import { branding } from './branding';

const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: branding.timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function calendarToday(now = new Date()): string {
  const parts = Object.fromEntries(calendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function dateForDisplay(day: string): Date {
  return new Date(day + 'T00:00:00Z');
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dateForDisplay(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(day: string, count: number): string {
  const date = dateForDisplay(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function mondayOf(day: string): string {
  const offset = (dateForDisplay(day).getUTCDay() + 6) % 7;
  return addDays(day, -offset);
}

export function firstOfMonth(day: string): string {
  return day.slice(0, 8) + '01';
}

export function addMonths(day: string, count: number): string {
  const date = dateForDisplay(day);
  date.setUTCMonth(date.getUTCMonth() + count, 1);
  return date.toISOString().slice(0, 10);
}

export function formatDay(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(dateForDisplay(day));
}

const rangeFormat = new Intl.DateTimeFormat('en-CA', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatWeek(monday: string): string {
  return rangeFormat.formatRange(dateForDisplay(monday), dateForDisplay(addDays(monday, 6)));
}
