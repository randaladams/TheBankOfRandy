import { addDays, addMonths, daysBetween } from './dates';
import type { BankData, Account, Pay } from './types';

const clampDay = (month: string, day: number) => {
  const last = Number(addDays(addMonths(`${month}-01`, 1), -1).slice(8));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
};
function nextIn(p: Pay, date: string): string {
  if (p.freq === 'weekly' || p.freq === 'biweekly') {
    const step = p.freq === 'weekly' ? 7 : 14;
    return addDays(p.anchor!, Math.ceil(daysBetween(p.anchor!, date) / step) * step);
  }
  const month = date.slice(0, 7), after = addMonths(`${month}-01`, 1).slice(0, 7);
  return [month, after].flatMap((m) => p.days!.map((d) => clampDay(m, d))).sort().find((d) => d >= date)!;
}

/**
 * The first payday on or after `date`. A child's pay is a list, oldest first, because a new job
 * must not change when past payments were due.
 */
export function nextPayday(pays: Pay[] | undefined, date: string): string | null {
  for (let i = 0; i < (pays?.length ?? 0); i++) {
    const found = nextIn(pays![i], date > pays![i].from ? date : pays![i].from);
    const end = pays![i + 1]?.from;
    if (!end || found < end) return found;
  }
  return null;
}
export const ALWAYS = '1900-01-01';
/** Adds a change of payday, or replaces everything when correcting a mistake. */
export const changePay = (pays: Pay[] | undefined, next: Pay, correct: boolean): Pay[] =>
  correct || !pays?.length ? [{ ...next, from: ALWAYS }] : [...pays.filter((p) => p.from < next.from), next];

export const paysOf = (d: BankData, a: Account) => d.children.find((c) => c.id === a.childId)?.pays;

/** 10001 in halves → 5000 + 5001, so the parts always add up. */
export function splitAmount(amount: number, parts: number): number[] {
  const each = Math.floor(amount / parts);
  return Array.from({ length: parts }, (_, i) => (i < parts - 1 ? each : amount - each * (parts - 1)));
}
