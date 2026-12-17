import type { Frequency } from './types';

// Dates are plain YYYY-MM-DD strings so a time zone can never shift an entry by a day.
const iso = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const parts = (s: string) => s.split('-').map(Number) as [number, number, number];
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function today(now = new Date()): string {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
export function addDays(s: string, n: number): string {
  const [y, m, d] = parts(s);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function addMonths(s: string, n: number): string {
  const [y, m, d] = parts(s);
  const t = y * 12 + (m - 1) + n;
  const ny = Math.floor(t / 12), nm = (t % 12) + 1;
  return iso(ny, nm, Math.min(d, daysIn(ny, nm)));
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

/** The n-th due date. Monthly counts from the original day, so Jan 31 → Feb 28 → Mar 31. */
export function dueDate(start: string, freq: Frequency, n: number): string {
  if (freq === 'weekly') return addDays(start, 7 * n);
  if (freq === 'biweekly') return addDays(start, 14 * n);
  if (freq === 'monthly') return addMonths(start, n);
  // 1st and 15th: the first one on or after the start date is number 0
  const [y, m, d] = parts(start);
  const half = (y * 12 + m - 1) * 2 + (d === 1 ? 0 : d <= 15 ? 1 : 2) + n;
  const month = Math.floor(half / 2);
  return iso(Math.floor(month / 12), (month % 12) + 1, half % 2 ? 15 : 1);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Reads US-style dates. A date with no year, or an impossible one, → null. */
export function parseDate(text: string): string | null {
  const s = text.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, '').replace(/\s+\d{1,2}:\d{2}.*$/, '');
  let y = 0, m = 0, d = 0, r: RegExpExecArray | null;
  if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s))) [m, d, y] = [+r[1], +r[2], +r[3]];
  else if ((r = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s))) [m, d, y] = [mon(r[1]), +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[-\s]([a-z]{3,9})\.?,?[-\s](\d{4}|\d{2})$/i.exec(s))) [d, m, y] = [+r[1], mon(r[2]), +r[3]];
  else return null;
  if (y < 100) y += 2000;
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return iso(y, m, d);
}
const mon = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

export function showDate(s: string, withYear = true): string {
  const [y, m, d] = parts(s);
  const name = MONTHS[m - 1];
  return `${name[0].toUpperCase()}${name.slice(1)} ${d}${withYear ? `, ${y}` : ''}`;
}
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const showDay = (s: string) => `${WEEK[new Date(s).getUTCDay()]}, ${showDate(s, false)}`;
export const FREQ_LABEL: Record<Frequency | 'payday', string> = {
  weekly: 'Every week', biweekly: 'Every 2 weeks', semimonthly: 'On the 1st and 15th', monthly: 'Every month', payday: 'Every payday',
};
