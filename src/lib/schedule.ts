import { addDays, addMonths, dueDate } from './dates';
import { signed } from './ledger';
import type { Account, Entry, Schedule } from './types';

export type DueStatus = 'onTime' | 'paidLate' | 'partial' | 'missed' | 'due' | 'upcoming' | 'skipped';
export interface Due { date: string; lateAfter: string; amount: number; paid: number; paidOn: string | null; status: DueStatus }
export interface ScheduleState {
  dues: Due[]; // everything due up to today, oldest first
  behind: number; // past its grace period and unpaid
  dueNow: number; // due, but still inside the grace period
  lateSince: string | null;
  next: Due | null; // next date that still needs money
}

const countFrom = (s: Schedule) =>
  s.freq === 'weekly' ? addDays(s.start, -6)
  : s.freq === 'biweekly' ? addDays(s.start, -13)
  : s.freq === 'semimonthly' ? addDays(s.start, -13)
  : addDays(addMonths(s.start, -1), 1);

/** Payments fill the oldest due date first, so paying early counts ahead and paying late catches up. */
export function evaluate(account: Account, entries: Entry[], today: string): ScheduleState | null {
  const s = account.schedule;
  if (!s || s.amount <= 0) return null;
  const isLoan = account.kind === 'loan';
  const mine = entries.filter((e) => e.accountId === account.id);
  const bal = mine.reduce((n, e) => n + signed(e), 0);
  const from = countFrom(s);
  const pays = mine
    .filter((e) => e.type === (isLoan ? 'payment' : 'deposit') && e.date >= from && e.date <= today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((e) => ({ date: e.date, left: e.amount }));
  const lastPay = pays.length ? pays[pays.length - 1].date : null;
  const paidOff = isLoan && mine.length > 0 && bal <= 0;

  const dues: Due[] = [];
  let next: Due | null = null;
  let p = 0;
  // Loans stop once what is left has been scheduled.
  let loanLeft = isLoan ? Math.max(bal, 0) : Infinity;

  for (let n = 0; n < 5000; n++) {
    const date = dueDate(s.start, s.freq, n);
    const past = date <= today;
    if (!past && (next || (paidOff && !pays[p]))) break;
    const lateAfter = addDays(date, s.graceDays);
    const due: Due = { date, lateAfter, amount: s.amount, paid: 0, paidOn: null, status: 'upcoming' };
    if (s.skipped.includes(date)) {
      if (past) dues.push({ ...due, status: 'skipped' });
      continue;
    }
    while (due.paid < due.amount && p < pays.length) {
      const take = Math.min(due.amount - due.paid, pays[p].left);
      due.paid += take; pays[p].left -= take; due.paidOn = pays[p].date;
      if (!pays[p].left) p++;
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

export interface PlannedNotice { id: number; title: string; body: string; date: string }

/** Phone notifications for the coming due dates. Rebuilt whenever anything changes. */
export function planNotices(
  accounts: Account[], entries: Entry[], nameOf: (a: Account) => string, today: string, fmt: (c: number) => string,
): PlannedNotice[] {
  const out: PlannedNotice[] = [];
  for (const a of accounts) {
    const st = evaluate(a, entries, today);
    const s = a.schedule;
    if (!st || !s || !st.next) continue;
    const what = a.kind === 'loan' ? 'loan payment' : 'savings deposit';
    let n = 0;
    while (dueDate(s.start, s.freq, n) < st.next.date) n++;
    let left = a.kind === 'loan'
      ? entries.reduce((sum, e) => (e.accountId === a.id ? sum + signed(e) : sum), 0) - st.behind
      : Infinity;
    for (let k = 0; k < 3; k++) {
      const date = dueDate(s.start, s.freq, n + k);
      if (s.skipped.includes(date)) continue;
      const amount = Math.min(left, k === 0 ? st.next.amount - st.next.paid : s.amount);
      if (amount <= 0) break;
      left -= amount;
      out.push({ id: 0, date, title: `${nameOf(a)}: ${what} due today`, body: `${fmt(amount)} is due.` });
      out.push({
        id: 0, date: addDays(date, s.graceDays + 1), title: `${nameOf(a)}: ${what} is late`,
        body: `${fmt(amount)} was due. Tap to record it or send a reminder.`,
      });
    }
  }
  return out.filter((x) => x.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 60)
    .map((x, i) => ({ ...x, id: i + 1 }));
}
