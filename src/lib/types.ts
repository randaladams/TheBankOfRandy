export type AccountKind = 'savings' | 'loan' | 'house';
export type Frequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';
export type EntryType =
  | 'opening' | 'deposit' | 'withdrawal' | 'interest' // savings
  | 'lend' | 'payment' | 'charge' // loans (plus 'opening')
  | 'bill'; // house expenses (plus 'payment', 'charge' and 'opening')
export type SourceId =
  | 'cash' | 'check' | 'cashapp' | 'venmo' | 'zelle' | 'paypal' | 'bank' | 'other' | 'unknown';

/** When a child gets paid. `anchor` is any one payday; `days` are days of the month (31 = last day). */
export interface Pay { from: string; freq: Frequency; anchor?: string; days?: number[] }

export interface Child { id: string; name: string; phone: string; color: number; pays?: Pay[] }

/** A payment Randy let them skip. Kept for the record, never counted as late. */
export interface Skip {
  id: string; date: string; // the due date that was skipped
  amount: number; note: string;
  to?: string; // house expenses only: when the skipped money is due instead
}

export interface Schedule {
  amount: number; // cents
  freq: Frequency | 'payday';
  start: string; // first due date, YYYY-MM-DD
  graceDays: number;
}

/** One monthly house expense, such as the child's share of rent. */
export interface Bill {
  id: string; name: string; amount: number;
  day: number; // day of the month it is due; short months use their last day
  next: string; // the next due date that hasn't been added to the account yet
}

export interface Account {
  id: string; childId: string; kind: AccountKind; name: string; schedule: Schedule | null;
  bills?: Bill[]; graceDays?: number; // house expenses only
  split?: 1 | 2 | 4; // house expenses only: pay on paydays, in this many parts
  skips?: Skip[];
}

/** Amounts are always positive whole cents; `type` decides the direction. */
export interface Entry {
  id: string; accountId: string; type: EntryType; amount: number; date: string;
  source: SourceId; note: string; batchId?: string;
}

export interface Transfer {
  id: string; date: string; amount: number;
  direction: 'toBank' | 'fromBank';
  money: 'savings' | 'loans'; // kids' savings, or payments they made to Randy (his own money)
  source: SourceId; note: string;
}

export interface Settings { bankName: string; notify: boolean }

export interface BankData {
  version: 1; rev: number;
  children: Child[]; accounts: Account[]; entries: Entry[]; transfers: Transfer[];
  settings: Settings;
}

export const emptyData = (): BankData => ({
  version: 1, rev: 0, children: [], accounts: [], entries: [], transfers: [],
  settings: { bankName: 'The Bank of Randy', notify: false },
});

export const SOURCES: { id: SourceId; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'check', label: 'Check' },
  { id: 'cashapp', label: 'Cash App' },
  { id: 'venmo', label: 'Venmo' },
  { id: 'zelle', label: 'Zelle' },
  { id: 'paypal', label: 'PayPal' },
  { id: 'bank', label: 'Bank transfer' },
  { id: 'other', label: 'Other' },
];
export const sourceLabel = (s: SourceId) => SOURCES.find((x) => x.id === s)?.label ?? 'Not recorded';

export const TYPE_LABEL: Record<EntryType, string> = {
  opening: 'Starting balance', deposit: 'Deposit', withdrawal: 'Withdrawal', interest: 'Interest',
  lend: 'Money lent', payment: 'Payment', charge: 'Interest or fee', bill: 'House bill',
};
export const TYPES_FOR: Record<AccountKind, EntryType[]> = {
  savings: ['deposit', 'withdrawal', 'interest', 'opening'],
  loan: ['payment', 'lend', 'charge', 'opening'],
  house: ['payment', 'bill', 'charge', 'opening'],
};
export const DEFAULT_NAME: Record<AccountKind, string> = { savings: 'Savings', loan: 'Loan', house: 'House expenses' };
/** Bills read better by name ("Rent") than by type. */
export const entryTitle = (e: Pick<Entry, 'type' | 'note'>) => (e.type === 'bill' && e.note ? e.note : TYPE_LABEL[e.type]);

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
