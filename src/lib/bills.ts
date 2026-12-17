import { addDays, addMonths } from './dates';
import { byDate, signed } from './ledger';
import { nextPayday, splitAmount } from './pay';
import { dueDates, evaluate } from './schedule';
import type { Account, BankData, Bill, Child, Entry, Pay } from './types';

/** The following month's due date, keeping the original day (31st → Feb 28 → Mar 31). */
export function nextMonth(date: string, day: number): string {
  const first = addMonths(`${date.slice(0, 7)}-01`, 1);
  const last = addDays(addMonths(first, 1), -1);
  return `${first.slice(0, 7)}-${String(Math.min(day, Number(last.slice(8)))).padStart(2, '0')}`;
}

/** Every due date from the bill's next one up to and including `today`. */
export function datesDue(bill: Pick<Bill, 'next' | 'day'>, today: string): string[] {
  const out: string[] = [];
  for (let d = bill.next; d <= today && out.length < 600; d = nextMonth(d, bill.day)) out.push(d);
  return out;
}

/**
 * Adds each monthly bill to the child's account once its due date arrives. `next` moves on
 * as bills are added, so a month that was corrected or deleted is never added again.
 */
export function postBills(d: BankData, today: string): number {
  let added = 0;
  const ids = new Set(d.entries.map((e) => e.id));
  for (const a of d.accounts) for (const b of a.bills ?? []) {
    for (const date of datesDue(b, today)) {
      const id = `${b.id}:${date}`;
      if (!ids.has(id)) {
        d.entries.push({ id, accountId: a.id, type: 'bill', amount: b.amount, date, source: 'unknown', note: b.name });
        added++;
      }
      b.next = nextMonth(date, b.day);
    }
  }
  return added;
}

export interface OwedItem { entry: Entry; due: string; amount: number; left: number; late: boolean; part: number; of: number }

/** When each part of a bill is due: on its own date, or spread over the next paydays. */
function partsOf(a: Account, date: string, amount: number, pays?: Pay[]): { due: string; amount: number }[] {
  const moved = new Map(a.skips?.map((s) => [s.date, s.to]));
  const settle = (due: string) => { for (let to = moved.get(due); to && to > due; to = moved.get(due)) due = to; return due; };
  const first = a.split ? nextPayday(pays, date) : null;
  if (!first) return [{ due: settle(date), amount }];
  let due = first;
  return splitAmount(amount, a.split!).map((part, i) => {
    if (i) due = nextPayday(pays, addDays(due, 1))!;
    return { due: settle(due), amount: part };
  });
}

/** Payments cover the oldest due date first. Returns every part in due order, and any money paid ahead. */
export function owedItems(a: Account, entries: Entry[], today: string, pays?: Pay[]): { items: OwedItem[]; credit: number } {
  const mine = entries.filter((e) => e.accountId === a.id).sort(byDate);
  let pot = mine.reduce((n, e) => (e.type === 'payment' ? n + e.amount : n), 0);
  const items = mine.filter((e) => signed(e) > 0)
    .flatMap((entry) => partsOf(a, entry.date, entry.amount, pays).map((p, i, all) => ({ entry, ...p, part: i + 1, of: all.length })))
    .sort((x, y) => (x.due < y.due ? -1 : x.due > y.due ? 1 : 0))
    .map((p) => {
      const paid = Math.min(pot, p.amount);
      pot -= paid;
      const left = p.amount - paid;
      return { ...p, left, late: left > 0 && addDays(p.due, a.graceDays ?? 0) < today };
    });
  return { items, credit: pot };
}

export interface OpenDate { date: string; amount: number; late: boolean }

/** Every date that still needs money, oldest first: late ones, then what is coming up. */
export function openDates(a: Account, entries: Entry[], today: string, pays?: Pay[], ahead = 3): OpenDate[] {
  return a.kind === 'house' ? houseDates(a, entries, today, pays, ahead) : scheduleDates(a, entries, today, pays, ahead);
}

function houseDates(a: Account, entries: Entry[], today: string, pays: Pay[] | undefined, ahead: number): OpenDate[] {
  const { items, credit } = owedItems(a, entries, today, pays);
  const bills = a.bills ?? [];
  // Look far enough ahead to include at least one round of bills, however far off it starts.
  const first = bills.reduce((x, b) => (b.next < x ? b.next : x), '9999');
  let end = addMonths(today, ahead);
  if (bills.length && addMonths(first, 1) > end) end = addMonths(first, 1);
  const future = bills.flatMap((b) => datesDue(b, end).flatMap((date) => partsOf(a, date, b.amount, pays)))
    .sort((x, y) => (x.due < y.due ? -1 : x.due > y.due ? 1 : 0));
  let pot = credit;
  const parts = [
    ...items.filter((i) => i.left > 0).map((i) => ({ due: i.due, amount: i.left, late: i.late })),
    ...future.map((f) => { const used = Math.min(pot, f.amount); pot -= used; return { due: f.due, amount: f.amount - used, late: false }; }),
  ];
  const days = new Map<string, OpenDate>();
  for (const p of parts) {
    // Past the horizon, later bills would still add to the amount, so don't quote a partial one.
    if (!p.amount || (p.due > end && bills.length)) continue;
    const day = days.get(p.due) ?? { date: p.due, amount: 0, late: p.late };
    day.amount += p.amount;
    days.set(p.due, day);
  }
  const all = [...days.values()].sort((x, y) => (x.date < y.date ? -1 : 1));
  return [...all.filter((x) => x.late), ...all.filter((x) => !x.late).slice(0, ahead)];
}

function scheduleDates(a: Account, entries: Entry[], today: string, pays: Pay[] | undefined, ahead: number): OpenDate[] {
  const st = evaluate(a, entries, today, pays), s = a.schedule, dueOn = s && dueDates(s, pays);
  if (!st || !s || !dueOn) return [];
  const out: OpenDate[] = st.dues.filter((d) => d.status === 'missed' || d.status === 'partial')
    .map((d) => ({ date: d.date, amount: d.amount - d.paid, late: true }));
  if (!st.next) return out;
  const skipped = new Set(a.skips?.map((x) => x.date));
  let n = 0, found = 0;
  while (dueOn(n) < st.next.date) n++;
  let left = a.kind === 'loan'
    ? entries.reduce((sum, e) => (e.accountId === a.id ? sum + signed(e) : sum), 0) - st.behind
    : Infinity;
  for (; found < ahead; n++) {
    const date = dueOn(n);
    if (skipped.has(date)) continue;
    const amount = Math.min(left, date === st.next.date ? st.next.amount - st.next.paid : s.amount);
    if (amount <= 0) break;
    left -= amount; found++;
    out.push({ date, amount, late: false });
  }
  return out;
}

export interface Standing { behind: number; lateSince: string | null; next: OpenDate | null }

/** What is late and what comes next, for any kind of account. */
export function standing(a: Account, entries: Entry[], today: string, pays?: Pay[]): Standing | null {
  if (a.kind !== 'house' && !evaluate(a, entries, today, pays)) return null;
  const open = openDates(a, entries, today, pays), late = open.filter((x) => x.late);
  return { behind: late.reduce((n, x) => n + x.amount, 0), lateSince: late[0]?.date ?? null, next: open.find((x) => !x.late) ?? null };
}

/** The due date after this one, where a skipped house payment goes unless Randy picks another day. */
export function moveTo(a: Account, date: string, today: string, pays?: Pay[]): string {
  const after = date > today ? date : today;
  const payday = a.split ? nextPayday(pays, addDays(after, 1)) : null;
  if (payday) return payday;
  let to = date;
  while (to <= after) to = nextMonth(to, Number(date.slice(8)));
  return to;
}

export interface PlannedNotice { id: number; title: string; body: string; date: string }

/** Phone notifications for the coming due dates. Rebuilt whenever anything changes. */
export function planNotices(
  accounts: Account[], entries: Entry[], childOf: (a: Account) => Child | undefined, today: string, fmt: (c: number) => string,
): PlannedNotice[] {
  const out: PlannedNotice[] = [];
  for (const a of accounts) {
    const child = childOf(a);
    const what = a.kind === 'house' ? 'house expenses' : a.kind === 'loan' ? 'loan payment' : 'savings deposit';
    const grace = a.kind === 'house' ? a.graceDays ?? 0 : a.schedule?.graceDays ?? 0;
    for (const { date, amount, late } of openDates(a, entries, today, child?.pays)) {
      if (late) continue;
      out.push({ id: 0, date, title: `${child?.name ?? ''}: ${what} due today`, body: `${fmt(amount)} is due.` });
      out.push({
        id: 0, date: addDays(date, grace + 1), title: `${child?.name ?? ''}: ${what} ${a.kind === 'house' ? 'are' : 'is'} late`,
        body: `${fmt(amount)} was due. Tap to record it or send a reminder.`,
      });
    }
  }
  return out.filter((x) => x.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 60)
    .map((x, i) => ({ ...x, id: i + 1 }));
}
