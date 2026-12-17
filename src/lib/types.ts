export type AccountKind = 'savings' | 'loan';
export type Frequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';
export type EntryType =
  | 'opening' | 'deposit' | 'withdrawal' | 'interest' // savings
  | 'lend' | 'payment' | 'charge'; // loans (plus 'opening')
export type SourceId =
  | 'cash' | 'check' | 'cashapp' | 'venmo' | 'zelle' | 'paypal' | 'bank' | 'other' | 'unknown';

export interface Child { id: string; name: string; phone: string; color: number }

export interface Schedule {
  amount: number; // cents
  freq: Frequency;
  start: string; // first due date, YYYY-MM-DD
  graceDays: number;
  skipped: string[]; // due dates Randy has excused
}

export interface Account {
  id: string; childId: string; kind: AccountKind; name: string; schedule: Schedule | null;
}

/** Amounts are always positive whole cents; `type` decides the direction. */
export interface Entry {
  id: string; accountId: string; type: EntryType; amount: number; date: string;
  source: SourceId; note: string; batchId?: string;
}

export interface Transfer {
  id: string; date: string; amount: number;
  direction: 'toBank' | 'fromBank';
  money: 'savings' | 'loans'; // kids' savings, or loan payments (Randy's own money)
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
  lend: 'Money lent', payment: 'Loan payment', charge: 'Interest or fee',
};
export const TYPES_FOR: Record<AccountKind, EntryType[]> = {
  savings: ['deposit', 'withdrawal', 'interest', 'opening'],
  loan: ['payment', 'lend', 'charge', 'opening'],
};

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
