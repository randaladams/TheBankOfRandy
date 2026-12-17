import type { Account, BankData, Entry, EntryType, SourceId } from './types';

const PLUS: EntryType[] = ['opening', 'deposit', 'interest', 'lend', 'charge', 'bill'];
/** Effect on the account's balance. On a loan, the balance is what the child owes. */
export const signed = (e: Pick<Entry, 'type' | 'amount'>) => (PLUS.includes(e.type) ? e.amount : -e.amount);

export const byDate = (a: Entry, b: Entry) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : (a.type === 'opening' ? 0 : 1) - (b.type === 'opening' ? 0 : 1);

export const entriesOf = (d: BankData, accountId: string) =>
  d.entries.filter((e) => e.accountId === accountId).sort(byDate);

export const balance = (d: BankData, accountId: string) =>
  d.entries.reduce((sum, e) => (e.accountId === accountId ? sum + signed(e) : sum), 0);

export function withRunning(entries: Entry[]): { entry: Entry; after: number }[] {
  let run = 0;
  return entries.map((entry) => ({ entry, after: (run += signed(entry)) }));
}

export const accountsOf = (d: BankData, childId: string) =>
  d.accounts.filter((a) => a.childId === childId).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
const ORDER = ['savings', 'loan', 'house'];

export function childTotals(d: BankData, childId: string) {
  let savings = 0, loans = 0, house = 0;
  for (const a of accountsOf(d, childId)) {
    if (a.kind === 'savings') savings += balance(d, a.id);
    else if (a.kind === 'loan') loans += balance(d, a.id);
    else house += balance(d, a.id);
  }
  return { savings, loans, house };
}

/** Money that arrives in, or is paid out of, the bank without a separate transfer. */
export const isBankSource = (s: SourceId) => s === 'bank' || s === 'zelle';

/**
 * Where the kids' savings sit. Moving money to the bank never changes a child's
 * balance; it only moves it from "not in the bank" to "in the bank".
 */
export function holdings(d: BankData) {
  const savings = new Set(d.accounts.filter((a) => a.kind === 'savings').map((a) => a.id));
  let held = 0, inBank = 0, owed = 0;
  for (const e of d.entries) {
    if (!savings.has(e.accountId)) { owed += signed(e); continue; }
    held += signed(e);
    if (isBankSource(e.source)) inBank += signed(e);
  }
  for (const t of d.transfers) if (t.money === 'savings') inBank += t.direction === 'toBank' ? t.amount : -t.amount;
  return { held, inBank, notInBank: held - inBank, owed };
}

export function loanProgress(d: BankData, a: Account) {
  let lent = 0, paid = 0;
  for (const e of entriesOf(d, a.id)) e.type === 'payment' ? (paid += e.amount) : (lent += e.amount);
  return { lent, paid };
}
