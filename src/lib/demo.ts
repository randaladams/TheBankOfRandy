import { addDays, today } from './dates';
import { emptyData, type BankData, type Entry } from './types';

/** Invented people and amounts, for trying the app out. */
export function demoData(): BankData {
  const d = emptyData(), t = today();
  const ago = (n: number) => addDays(t, -n);
  d.children = [{ id: 'a', name: 'Alex', phone: '', color: 0 }, { id: 'b', name: 'Jordan', phone: '', color: 1, pays: [{ from: '1900-01-01', freq: 'biweekly', anchor: addDays(t, 8) }] }, { id: 'c', name: 'Casey', phone: '', color: 2 }];
  d.accounts = [
    { id: 'as', childId: 'a', kind: 'savings', name: 'Savings', schedule: { amount: 2500, freq: 'biweekly', start: ago(59), graceDays: 3 } },
    { id: 'al', childId: 'a', kind: 'loan', name: 'Car', schedule: { amount: 15000, freq: 'monthly', start: ago(66), graceDays: 5 } },
    { id: 'bs', childId: 'b', kind: 'savings', name: 'Savings', schedule: null },
    { id: 'bh', childId: 'b', kind: 'house', name: 'House expenses', schedule: null, graceDays: 3, split: 2,
      skips: [{ id: 's1', date: ago(6), amount: 23250, note: 'Short week at work', to: addDays(t, 8) }], bills: [
      { id: 'rent', name: 'Rent', amount: 30000, day: Number(ago(40).slice(8)), next: ago(40) },
      { id: 'phone', name: 'Phones', amount: 4500, day: Number(ago(40).slice(8)), next: ago(40) },
      { id: 'food', name: 'Food', amount: 12000, day: Number(ago(40).slice(8)), next: ago(40) }] },
    { id: 'cl', childId: 'c', kind: 'loan', name: 'Laptop', schedule: { amount: 5000, freq: 'monthly', start: ago(50), graceDays: 5 } },
  ];
  let n = 0;
  const add = (accountId: string, type: Entry['type'], dollars: number, days: number, source: Entry['source'], note = '') =>
    d.entries.push({ id: `d${n++}`, accountId, type, amount: dollars * 100, date: ago(days), source, note });
  add('as', 'opening', 310, 80, 'unknown'); add('as', 'deposit', 25, 59, 'cash'); add('as', 'deposit', 25, 38, 'cashapp'); add('as', 'withdrawal', 60, 33, 'cash', 'Concert'); add('as', 'deposit', 25, 31, 'venmo'); add('as', 'deposit', 10, 15, 'cash');
  add('al', 'lend', 2400, 95, 'check', 'Used car'); add('al', 'payment', 150, 66, 'zelle'); add('al', 'payment', 150, 34, 'zelle');
  add('bs', 'deposit', 500, 70, 'check', 'Birthday'); add('bs', 'deposit', 120, 20, 'cash');
  add('bh', 'payment', 465, 38, 'venmo');
  add('cl', 'lend', 600, 75, 'bank'); add('cl', 'payment', 50, 49, 'cashapp'); add('cl', 'payment', 50, 18, 'cashapp');
  d.transfers = [{ id: 't1', date: ago(60), amount: 50000, direction: 'toBank', money: 'savings', source: 'check', note: '' }];
  return d;
}
