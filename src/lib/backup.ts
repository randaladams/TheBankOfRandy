import { emptyData, type BankData } from './types';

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
    if (!ok || !billsOk) return null;
    return { ...emptyData(), ...d, rev: Number(d.rev) || 0, settings: { ...emptyData().settings, ...d.settings } };
  } catch { return null; }
}
