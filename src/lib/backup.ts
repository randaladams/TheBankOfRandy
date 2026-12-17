import { emptyData, newId, type BankData } from './types';

/** Checks a saved file before it is trusted. Returns null for anything that isn't ours. */
export function readData(text: string): BankData | null {
  try {
    const d = JSON.parse(text);
    if (!d || d.version !== 1) return null;
    for (const k of ['children', 'accounts', 'entries', 'transfers']) if (!Array.isArray(d[k])) return null;
    const ok = d.entries.every((e: any) => Number.isInteger(e.amount) && e.amount >= 0 && /^\d{4}-\d\d-\d\d$/.test(e.date) && typeof e.type === 'string')
      && d.transfers.every((t: any) => Number.isInteger(t.amount) && /^\d{4}-\d\d-\d\d$/.test(t.date));
    const billsOk = d.accounts.every((a: any) => a.bills === undefined || (Array.isArray(a.bills) && a.bills.every((b: any) =>
      Number.isInteger(b.amount) && b.amount > 0 && Number.isInteger(b.day) && b.day >= 1 && b.day <= 31 && /^\d{4}-\d\d-\d\d$/.test(b.next))));
    const DAY = /^\d{4}-\d\d-\d\d$/;
    const skipsOk = d.accounts.every((a: any) => a.skips === undefined || (Array.isArray(a.skips) && a.skips.every((s: any) =>
      DAY.test(s.date) && Number.isInteger(s.amount) && (s.to === undefined || DAY.test(s.to)))));
    const paysOk = d.children.every((c: any) => c.pays === undefined || (Array.isArray(c.pays) && c.pays.every((p: any) => DAY.test(p.from)
      && (p.freq === 'weekly' || p.freq === 'biweekly' ? DAY.test(p.anchor)
        : Array.isArray(p.days) && p.days.length > 0 && p.days.every((n: any) => Number.isInteger(n) && n >= 1 && n <= 31)))));
    if (!ok || !billsOk || !skipsOk || !paysOk) return null;
    // Earlier versions kept excused dates on the schedule, without an amount or reason.
    for (const a of d.accounts) if (a.schedule?.skipped) {
      const old = a.schedule.skipped.map((date: string) => ({ id: newId(), date, amount: a.schedule.amount, note: '' }));
      if (old.length) a.skips = [...(a.skips ?? []), ...old];
      delete a.schedule.skipped;
    }
    return { ...emptyData(), ...d, rev: Number(d.rev) || 0, settings: { ...emptyData().settings, ...d.settings } };
  } catch { return null; }
}
