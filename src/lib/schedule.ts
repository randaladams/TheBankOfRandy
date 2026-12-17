import { addDays, addMonths, dueDate } from './dates';
import { signed } from './ledger';
import { nextPayday } from './pay';
import type { Account, Entry, Pay, Schedule } from './types';

export type DueStatus = 'onTime' | 'paidLate' | 'partial' | 'missed' | 'due' | 'upcoming' | 'skipped';
export interface Due { date: string; lateAfter: string; amount: number; paid: number; paidOn: string | null; status: DueStatus }
export interface ScheduleState {
  dues: Due[]; // everything due up to today, oldest first
  behind: number; // past its grace period and unpaid
  dueNow: number; // due, but still inside the grace period
  lateSince: string | null;
  next: Due | null; // next date that still needs money
}

/** Looks up the n-th due date, following the child's paydays when the schedule says so. */
export function dueDates(s: Schedule, pays?: Pay[]): ((n: number) => string) | null {
  const { freq } = s;
  if (freq !== 'payday') return (n) => dueDate(s.start, freq, n);
  const first = nextPayday(pays, s.start);
  if (!first) return null;
  const list = [first];
  return (n) => { while (list.length <= n) list.push(nextPayday(pays, addDays(list[list.length - 1], 1))!); return list[n]; };
}
/** Money counts toward the first due date from the day after the date before it. */
function countFrom(s: Schedule, first: string, pays?: Pay[]): string {
  if (s.freq === 'weekly') return addDays(s.start, -6);
  if (s.freq === 'biweekly' || s.freq === 'semimonthly') return addDays(s.start, -13);
  if (s.freq === 'monthly') return addDays(addMonths(s.start, -1), 1);
  let before = addDays(first, -32);
  for (let p = nextPayday(pays, before); p && p < first; p = nextPayday(pays, addDays(p, 1))) before = p;
  return addDays(before, 1);
}

/** Payments fill the oldest due date first, so paying early counts ahead and paying late catches up. */
export function evaluate(account: Account, entries: Entry[], today: string, pays?: Pay[]): ScheduleState | null {
  const s = account.schedule;
  if (!s || s.amount <= 0) return null;
  const dueOn = dueDates(s, pays);
  if (!dueOn) return null;
  const skipped = new Set(account.skips?.map((x) => x.date));
  const isLoan = account.kind === 'loan';
  const mine = entries.filter((e) => e.accountId === account.id);
  const bal = mine.reduce((n, e) => n + signed(e), 0);
  const from = countFrom(s, dueOn(0), pays);
  const payments = mine
    .filter((e) => e.type === (isLoan ? 'payment' : 'deposit') && e.date >= from && e.date <= today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((e) => ({ date: e.date, left: e.amount }));
  const lastPay = payments.length ? payments[payments.length - 1].date : null;
  const paidOff = isLoan && mine.length > 0 && bal <= 0;

  const dues: Due[] = [];
  let next: Due | null = null;
  let p = 0;
  // Loans stop once what is left has been scheduled.
  let loanLeft = isLoan ? Math.max(bal, 0) : Infinity;

  for (let n = 0; n < 5000; n++) {
    const date = dueOn(n);
    const past = date <= today;
    if (!past && (next || (paidOff && !payments[p]))) break;
    const lateAfter = addDays(date, s.graceDays);
    const due: Due = { date, lateAfter, amount: s.amount, paid: 0, paidOn: null, status: 'upcoming' };
    if (skipped.has(date)) {
      if (past) dues.push({ ...due, status: 'skipped' });
      continue;
    }
    while (due.paid < due.amount && p < payments.length) {
      const take = Math.min(due.amount - due.paid, payments[p].left);
      due.paid += take; payments[p].left -= take; due.paidOn = payments[p].date;
      if (!payments[p].left) p++;
    }
    let short = due.amount - due.paid;
    if (isLoan && short > 0) {
      // Never ask for more than the loan has left (a smaller final payment is a full one).
      short = Math.min(short, loanLeft);
      loanLeft -= short;
      due.amount = due.paid + short;
      if (due.amount === 0) {
        if (paidOff && lastPay && date <= lastPay) { due.paidOn = lastPay; } else break;
      }
    }
    const full = short === 0;
    if (full) due.status = due.paidOn && due.paidOn > lateAfter ? 'paidLate' : 'onTime';
    else if (today > lateAfter) due.status = due.paid ? 'partial' : 'missed';
    else due.status = past ? 'due' : 'upcoming';
    if (past) dues.push(due);
    if (!full && today <= lateAfter && !next) next = due;
  }

  const lateOnes = dues.filter((d) => d.status === 'partial' || d.status === 'missed');
  const sum = (list: Due[]) => list.reduce((n, d) => n + d.amount - d.paid, 0);
  return {
    dues, next,
    behind: sum(lateOnes),
    dueNow: sum(dues.filter((d) => d.status === 'due')),
    lateSince: lateOnes[0]?.date ?? null,
  };
}
