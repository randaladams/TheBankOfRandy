import { addDays, addMonths, dueDate } from './dates';
import { byDate, signed } from './ledger';
import { evaluate } from './schedule';
import type { Account, BankData, Bill, Entry } from './types';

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

export interface OwedItem { entry: Entry; paid: number; left: number; late: boolean }
/** Payments cover the oldest bill first. Returns every item, oldest first, and any money paid ahead. */
export function owedItems(a: Account, entries: Entry[], today: string): { items: OwedItem[]; credit: number } {
  const mine = entries.filter((e) => e.accountId === a.id).sort(byDate);
  let pot = mine.reduce((n, e) => (e.type === 'payment' ? n + e.amount : n), 0);
  const items = mine.filter((e) => signed(e) > 0).map((entry) => {
    const paid = Math.min(pot, entry.amount);
    pot -= paid;
    const left = entry.amount - paid;
    return { entry, paid, left, late: left > 0 && addDays(entry.date, a.graceDays ?? 0) < today };
  });
  return { items, credit: pot };
}

export interface Standing { behind: number; lateSince: string | null; next: { date: string; amount: number } | null }

/** What is late and what comes next, for any kind of account. */
export function standing(a: Account, entries: Entry[], today: string): Standing | null {
  if (a.kind !== 'house') {
    const st = evaluate(a, entries, today);
    return st && { behind: st.behind, lateSince: st.lateSince, next: st.next && { date: st.next.date, amount: st.next.amount - st.next.paid } };
  }
  const { items } = owedItems(a, entries, today);
  const late = items.filter((i) => i.late);
  return {
    behind: late.reduce((n, i) => n + i.left, 0),
    lateSince: late[0]?.entry.date ?? null,
    next: comingUp(a, entries, today, 1)[0] ?? null,
  };
}

/** Unpaid dates still inside the grace period, then future bills, less anything paid ahead. */
export function comingUp(a: Account, entries: Entry[], today: string, months: number): { date: string; amount: number }[] {
  const { items, credit } = owedItems(a, entries, today);
  const byDay = new Map<string, number>();
  const put = (date: string, amount: number) => byDay.set(date, (byDay.get(date) ?? 0) + amount);
  for (const i of items) if (i.left && !i.late) put(i.entry.date, i.left);
  const future = new Map<string, number>();
  for (const b of a.bills ?? []) {
    let date = b.next;
    for (let k = 0; k < months + 1; k++, date = nextMonth(date, b.day)) future.set(date, (future.get(date) ?? 0) + b.amount);
  }
  let pot = credit;
  for (const [date, amount] of [...future].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const used = Math.min(pot, amount);
    pot -= used;
    if (amount > used) put(date, amount - used);
  }
  return [...byDay].map(([date, amount]) => ({ date, amount })).sort((x, y) => (x.date < y.date ? -1 : 1));
}

export interface PlannedNotice { id: number; title: string; body: string; date: string }

/** Phone notifications for the coming due dates. Rebuilt whenever anything changes. */
export function planNotices(
  accounts: Account[], entries: Entry[], nameOf: (a: Account) => string, today: string, fmt: (c: number) => string,
): PlannedNotice[] {
  const out: PlannedNotice[] = [];
  const add = (a: Account, what: string, date: string, amount: number, grace: number) => {
    const many = a.kind === 'house';
    out.push({ id: 0, date, title: `${nameOf(a)}: ${what} due today`, body: `${fmt(amount)} is due.` });
    out.push({
      id: 0, date: addDays(date, grace + 1), title: `${nameOf(a)}: ${what} ${many ? 'are' : 'is'} late`,
      body: `${fmt(amount)} was due. Tap to record it or send a reminder.`,
    });
  };
  for (const a of accounts) {
    if (a.kind === 'house') {
      for (const u of comingUp(a, entries, today, 2)) add(a, 'house expenses', u.date, u.amount, a.graceDays ?? 0);
      continue;
    }
    const st = evaluate(a, entries, today);
    const s = a.schedule;
    if (!st || !s || !st.next) continue;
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
      add(a, a.kind === 'loan' ? 'loan payment' : 'savings deposit', date, amount, s.graceDays);
    }
  }
  return out.filter((x) => x.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 60)
    .map((x, i) => ({ ...x, id: i + 1 }));
}
