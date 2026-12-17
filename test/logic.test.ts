import { describe, expect, it } from 'vitest';
import { readData } from '../src/lib/backup';
import { addDays, addMonths, dueDate, parseDate } from '../src/lib/dates';
import { applyImport, guessMapping, parseTable, planImport, readSource } from '../src/lib/importer';
import { balance, holdings } from '../src/lib/ledger';
import { balanceMessage, reminderMessage, statementMessage, whatsappLink, whatsappNumber } from '../src/lib/messages';
import { ALWAYS, changePay, nextPayday, splitAmount } from '../src/lib/pay';
import { money, parseMoney } from '../src/lib/money';
import { moveTo, nextMonth, openDates, owedItems, planNotices, postBills, standing } from '../src/lib/bills';
import { evaluate } from '../src/lib/schedule';
import { emptyData, type Account, type BankData, type Entry, type Pay, type Schedule } from '../src/lib/types';

const sched = (over: Partial<Schedule> = {}): Schedule => ({ amount: 2000, freq: 'weekly', start: '2026-11-06', graceDays: 2, ...over });
const acct = (kind: 'savings' | 'loan', schedule: Schedule | null = null): Account => ({ id: 'a', childId: 'c', kind, name: kind === 'loan' ? 'Loan' : 'Savings', schedule });
let n = 0;
const e = (type: Entry['type'], amount: number, date: string, over: Partial<Entry> = {}): Entry =>
  ({ id: `e${n++}`, accountId: 'a', type, amount, date, source: 'cash', note: '', ...over });
const bank = (a: Account[], entries: Entry[]): BankData => ({ ...emptyData(), children: [{ id: 'c', name: 'Emma', phone: '(555) 010-1234', color: 0 }], accounts: a, entries });

describe('money', () => {
  it.each([['$1,234.50', 123450], ['(20.00)', -2000], ['-$20', -2000], ['$-20', -2000], ['20-', -2000], ['.5', 50], ['0', 0], ['12.3400', 1234], ['19.99', 1999]])('%s', (t, c) => expect(parseMoney(t)).toBe(c));
  it.each(['', 'abc', '1,23', '12.345', '20 + 5', '$', '-', '1.2.3'])('refuses %s', (t) => expect(parseMoney(t)).toBeNull());
  it('formats', () => { expect(money(-123456789)).toBe('-$1,234,567.89'); expect(money(5)).toBe('$0.05'); });
});
describe('dates', () => {
  it.each([['1/5/2025', '2025-01-05'], ['01/05/25', '2025-01-05'], ['2025-1-5', '2025-01-05'], ['Jan 5, 2025', '2025-01-05'], ['5-Jan-2025', '2025-01-05'], ['Fri, January 5 2025', '2025-01-05'], ['1/5/2025 10:30:00', '2025-01-05']])('%s', (t, d) => expect(parseDate(t)).toBe(d));
  it.each(['13/5/2025', '2/30/2025', '1/5', 'Total', ''])('refuses %s', (t) => expect(parseDate(t)).toBeNull());
  it('keeps month ends', () => { expect(addMonths('2026-01-31', 1)).toBe('2026-02-28'); expect(dueDate('2026-01-31', 'monthly', 2)).toBe('2026-03-31'); });
  it('1st and 15th', () => expect([0, 1, 2, 3].map((i) => dueDate('2026-12-10', 'semimonthly', i))).toEqual(['2026-12-15', '2027-01-01', '2027-01-15', '2027-02-01']));
});
describe('ledger', () => {
  it('a bank transfer moves money without changing any balance', () => {
    const d = bank([acct('savings')], [e('deposit', 10000, '2026-01-01'), e('deposit', 5000, '2026-01-02', { source: 'zelle' }), e('withdrawal', 1000, '2026-01-03')]);
    d.transfers.push({ id: 't', date: '2026-01-04', amount: 6000, direction: 'toBank', money: 'savings', source: 'cash', note: '' },
      { id: 'u', date: '2026-01-04', amount: 900, direction: 'toBank', money: 'loans', source: 'cash', note: '' });
    expect(balance(d, 'a')).toBe(14000);
    expect(holdings(d)).toEqual({ held: 14000, inBank: 11000, notInBank: 3000, owed: 0 });
  });
});
describe('late tracking', () => {
  const st = (entries: Entry[], today: string, s = sched()) => evaluate(acct('savings', s), entries, today)!;
  it('is due, then late after the grace period', () => {
    expect(st([], '2026-11-08')).toMatchObject({ behind: 0, dueNow: 2000 });
    expect(st([], '2026-11-09')).toMatchObject({ behind: 2000, dueNow: 0, lateSince: '2026-11-06' });
  });
  it('marks on time, paid late, partial', () => {
    const r = st([e('deposit', 2000, '2026-11-07'), e('deposit', 2000, '2026-11-18'), e('deposit', 500, '2026-11-20')], '2026-11-24');
    expect(r.dues.map((x) => x.status)).toEqual(['onTime', 'paidLate', 'partial']);
    expect(r.behind).toBe(1500);
    expect(r.next!.date).toBe('2026-11-27');
  });
  it('paying ahead covers future dates', () => {
    const r = st([e('deposit', 6000, '2026-11-01')], '2026-11-10');
    expect(r.behind + r.dueNow).toBe(0); expect(r.next!.date).toBe('2026-11-27');
  });
  it('ignores deposits from before the schedule', () => expect(st([e('deposit', 9000, '2026-10-01')], '2026-11-09').behind).toBe(2000));
  it('a skipped date is not owed', () => expect(evaluate({ ...acct('savings', sched()), skips: [{ id: 's', date: '2026-11-06', amount: 2000, note: '' }] }, [], '2026-11-09')!.behind).toBe(0));
  it('a loan never asks for more than is left, and stops when paid off', () => {
    const a = acct('loan', sched());
    const lend = e('lend', 5000, '2026-11-01');
    const pays = [e('payment', 2000, '2026-11-06'), e('payment', 2000, '2026-11-13')];
    expect(evaluate(a, [lend, ...pays], '2026-12-17')!.behind).toBe(1000);
    const done = evaluate(a, [lend, ...pays, e('payment', 1000, '2026-11-20')], '2026-12-17')!;
    expect(done).toMatchObject({ behind: 0, dueNow: 0, next: null });
    expect(done.dues.map((x) => x.status)).toEqual(['onTime', 'onTime', 'onTime']);
  });
  it('plans notices only for money still owed', () => {
    const a = acct('loan', sched());
    const notes = planNotices([a], [e('lend', 3000, '2026-11-01')], () => ({ id: 'c', name: 'Emma', phone: '', color: 0 }), '2026-11-05', money);
    expect(notes.map((x) => [x.date, x.body.split(' ')[0]])).toEqual([['2026-11-06', '$20.00'], ['2026-11-09', '$20.00'], ['2026-11-13', '$10.00'], ['2026-11-16', '$10.00']]);
  });
});
describe('house expenses', () => {
  const bill = (id: string, amount: number, next: string) => ({ id, name: id, amount, day: Number(next.slice(8)), next });
  const house = (...bills: ReturnType<typeof bill>[]): Account => ({ id: 'a', childId: 'c', kind: 'house', name: 'House expenses', schedule: null, graceDays: 3, bills });
  it('keeps the 31st through short months', () => expect([nextMonth('2026-12-31', 31), nextMonth('2027-01-31', 31), nextMonth('2027-02-28', 31)]).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']));
  it('adds each month once, and leaves corrected or deleted months alone', () => {
    const d = bank([house(bill('Rent', 30000, '2026-10-01'), bill('Food', 10000, '2026-10-15'))], []);
    expect(postBills(d, '2026-11-14')).toBe(3);
    expect(postBills(d, '2026-11-14')).toBe(0);
    d.entries.find((x) => x.id === 'Food:2026-10-15')!.amount = 8750;
    d.entries = d.entries.filter((x) => x.id !== 'Rent:2026-10-01');
    expect(postBills(d, '2026-11-15')).toBe(1);
    expect(balance(d, 'a')).toBe(8750 + 30000 + 10000);
  });
  it('changing the amount only affects later months', () => {
    const d = bank([house(bill('Rent', 30000, '2026-10-01'))], []); postBills(d, '2026-10-02');
    d.accounts[0].bills![0].amount = 35000; postBills(d, '2026-11-02');
    expect(d.entries.map((x) => x.amount)).toEqual([30000, 35000]);
  });
  it('payments cover the oldest first; late after the grace period', () => {
    const d = bank([house(bill('Rent', 30000, '2026-10-01'), bill('Food', 10000, '2026-10-01'))], [e('payment', 35000, '2026-10-02')]);
    postBills(d, '2026-11-01');
    expect(owedItems(d.accounts[0], d.entries, '2026-11-04').items.map((i) => [i.entry.note, i.left, i.late])).toEqual([['Rent', 0, false], ['Food', 5000, true], ['Rent', 30000, false], ['Food', 10000, false]]);
    expect(standing(d.accounts[0], d.entries, '2026-11-04')).toEqual({ behind: 5000, lateSince: '2026-10-01', next: { date: '2026-11-01', amount: 40000, late: false } });
    expect(standing(d.accounts[0], d.entries, '2026-11-05')).toMatchObject({ behind: 45000, next: { date: '2026-12-01', amount: 40000 } });
    expect(reminderMessage(d, d.children[0], '2026-11-04')).toContain('- Food, due Oct 1: $50.00');
    expect(holdings(d)).toMatchObject({ held: 0, owed: 45000 });
  });
  it('paying ahead reduces what comes next', () => {
    const d = bank([house(bill('Rent', 30000, '2026-12-01'))], [e('payment', 40000, '2026-11-20')]);
    expect(openDates(d.accounts[0], d.entries, '2026-11-21', undefined, 2)).toEqual([{ date: '2027-01-01', amount: 20000, late: false }]);
    expect(balanceMessage(d, d.children[0], '2026-11-21')).toContain('paid ahead by $400.00');
    expect(planNotices(d.accounts, d.entries, () => d.children[0], '2026-11-21', money)[0]).toMatchObject({ date: '2027-01-01', body: '$200.00 is due.' });
  });
});
describe('paydays', () => {
  const every2: Pay = { from: ALWAYS, freq: 'biweekly', anchor: '2026-12-04' };
  const run = (pays: Pay[], from: string, n: number) => { const out: string[] = []; for (let d = from; out.length < n;) { const p = nextPayday(pays, d)!; out.push(p); d = addDays(p, 1); } return out; };
  it('finds paydays before and after the one entered', () => {
    expect(run([every2], '2026-11-01', 4)).toEqual(['2026-11-06', '2026-11-20', '2026-12-04', '2026-12-18']);
    expect(run([{ from: ALWAYS, freq: 'semimonthly', days: [15, 31] }], '2027-02-01', 4)).toEqual(['2027-02-15', '2027-02-28', '2027-03-15', '2027-03-31']);
    expect(run([{ from: ALWAYS, freq: 'monthly', days: [1] }], '2026-12-02', 2)).toEqual(['2027-01-01', '2027-02-01']);
    expect(nextPayday(undefined, '2026-12-01')).toBeNull();
  });
  it('a new job leaves past paydays alone, unless correcting a mistake', () => {
    const next: Pay = { from: '2026-12-10', freq: 'weekly', anchor: '2026-12-15' };
    expect(run(changePay([every2], next, false), '2026-11-20', 4)).toEqual(['2026-11-20', '2026-12-04', '2026-12-15', '2026-12-22']);
    expect(run(changePay([every2], next, true), '2026-11-20', 2)).toEqual(['2026-11-24', '2026-12-01']);
  });
  it('splits to the cent', () => { expect(splitAmount(10001, 2)).toEqual([5000, 5001]); expect(splitAmount(1003, 4).reduce((a, b) => a + b)).toBe(1003); });

  const home = (over: Partial<Account> = {}): BankData => {
    const d = bank([{ id: 'a', childId: 'c', kind: 'house', name: 'House expenses', schedule: null, graceDays: 3, split: 2, bills: [{ id: 'Rent', name: 'Rent', amount: 30001, day: 1, next: '2026-12-01' }], ...over }], []);
    d.children[0].pays = [every2]; postBills(d, '2026-12-01'); return d;
  };
  const open = (d: BankData, today: string) => openDates(d.accounts[0], d.entries, today, d.children[0].pays).map((x) => [x.date, x.amount, x.late]);
  it('half of each bill is due on each of the next two paydays', () => {
    const d = home();
    expect(open(d, '2026-12-02')).toEqual([['2026-12-04', 15000, false], ['2026-12-18', 15001, false], ['2027-01-01', 15000, false]]);
    d.entries.push(e('payment', 10000, '2026-12-04'));
    expect(open(d, '2026-12-08')[0]).toEqual(['2026-12-04', 5000, true]);
  });
  it('a skipped house payment moves, stays owed, and can be skipped again', () => {
    const d = home(), a = d.accounts[0], pays = d.children[0].pays;
    expect(moveTo(a, '2026-12-04', '2026-12-05', pays)).toBe('2026-12-18');
    a.skips = [{ id: 's', date: '2026-12-04', amount: 15000, note: 'Hours cut', to: '2026-12-18' }];
    expect(open(d, '2026-12-10')[0]).toEqual(['2026-12-18', 30001, false]);
    expect(balance(d, 'a')).toBe(30001);
    a.skips.push({ id: 't', date: '2026-12-18', amount: 30001, note: '', to: '2027-01-01' });
    postBills(d, '2026-12-31');
    expect(open(d, '2026-12-31')[0]).toEqual(['2027-01-01', 45001, false]);
    expect(statementMessage(d, d.children[0], '2026-12')).toContain('Dec 4: Skipped $150.00, now due Dec 18 (Hours cut)');
  });
  it('without paydays, a skip moves to the next month still ahead', () => {
    const d = home({ split: undefined });
    expect(moveTo(d.accounts[0], '2026-12-01', '2027-01-20', undefined)).toBe('2027-02-01');
  });
  it('a loan can be due every payday, and skipping one adds it to the end', () => {
    const a = acct('loan', sched({ freq: 'payday', start: '2026-12-01', amount: 5000 }));
    const d = bank([a], [e('lend', 12000, '2026-11-01')]); d.children[0].pays = [every2];
    expect(open(d, '2026-12-01')).toEqual([['2026-12-04', 5000, false], ['2026-12-18', 5000, false], ['2027-01-01', 2000, false]]);
    a.skips = [{ id: 's', date: '2026-12-04', amount: 5000, note: '' }];
    expect(open(d, '2026-12-10')).toEqual([['2026-12-18', 5000, false], ['2027-01-01', 5000, false], ['2027-01-15', 2000, false]]);
  });
});
describe('import', () => {
  const plan = (csv: string, d = emptyData(), over = {}) => { const t = parseTable(csv); return planImport(t, { ...guessMapping(t), ...over }, d); };
  const csv = 'Bank of Randy,,,,,\nDate,Name,Account,Type,Amount,Method,Notes\n1/5/2025,Emma,Savings,Deposit,"$1,020.00",Cash App,bday\n1/6/2025,Emma,Savings,Withdrawal,$5.00,cash,\n1/7/2025,Emma,Loan,Payment,$10,check 12,\n1/7/2025,Emma,Loan,Payment,$10,check 12,\nTotal,,,,$1040,,\n1/8/2025,Emma,Savings,Mystery,$3,,';
  it('reads a typical sheet and reports what it skipped', () => {
    const p = plan(csv);
    expect(p.rows.map((r) => [r.type, r.amount, r.source])).toEqual([['deposit', 102000, 'cashapp'], ['withdrawal', 500, 'cash'], ['payment', 1000, 'check'], ['payment', 1000, 'check']]);
    expect(p.problems.map((x) => x.line)).toEqual([7, 8]);
  });
  it('importing twice adds nothing, and an added row comes through', () => {
    const d = emptyData(); applyImport(d, plan(csv, d));
    expect(d.entries.length).toBe(4); expect(d.children.length).toBe(1); expect(d.accounts.length).toBe(2);
    expect(plan(csv, d).rows.every((r) => r.duplicate)).toBe(true);
    const again = plan(csv + '\n1/7/2025,emma,Loan,Payment,$10,,', d);
    expect(again.rows.filter((r) => !r.duplicate).length).toBe(1);
  });
  it('reads separate in and out columns, pasted with tabs', () => {
    const p = plan('Date\tDeposit\tWithdrawal\tBalance\n1/1/2025\t$50\t\t$50\n1/2/2025\t\t$20\t$30', emptyData(), { fixedChild: 'Sam' });
    expect(p.rows.map((r) => [r.child, r.type, r.amount])).toEqual([['Sam', 'deposit', 5000], ['Sam', 'withdrawal', 2000]]);
    expect(p.totals[0].after).toBe(3000);
  });
  it('signed amounts', () => {
    expect(plan('Date,Amount\n1/1/2025,50\n1/2/2025,-20', emptyData(), { fixedChild: 'Sam', defaultKind: 'loan', plusOnLoan: 'lend' }).rows.map((r) => r.type)).toEqual(['lend', 'payment']);
  });
  it('reads a sheet with no headings, an undated starting balance and a mixed last column', () => {
    const p = plan('$500.00,Balance Forward,,Bank + Cash,,\n$50.00,1/10/2025,,Cash App,,\n-$20,01/20/2025,,Books,,\n$50,2/1/2025,,cash app ,$580.00,Total', emptyData(), { fixedChild: 'Sam' });
    expect(p.problems).toEqual([]);
    expect(p.rows.map((r) => [r.type, r.amount, r.date, r.source, r.note])).toEqual([
      ['opening', 50000, '2025-01-09', 'unknown', 'Bank + Cash'], ['deposit', 5000, '2025-01-10', 'cashapp', ''],
      ['withdrawal', 2000, '2025-01-20', 'unknown', 'Books'], ['deposit', 5000, '2025-02-01', 'cashapp', '']]);
    expect([p.totals[0].after, p.sheetTotal]).toEqual([58000, 58000]);
  });
  it('sources', () => expect(['Cash App', 'CashApp', 'cash', 'Cheque', 'venmo', 'gift card', 'Bank + cash', ''].map(readSource)).toEqual(['cashapp', 'cashapp', 'cash', 'check', 'venmo', 'unknown', 'unknown', 'unknown']));
});
describe('messages', () => {
  it('phone numbers', () => { expect(whatsappNumber('(555) 010-1234')).toBe('15550101234'); expect(whatsappNumber('+44 20 7946 0958')).toBe('442079460958'); expect(whatsappNumber('123')).toBe(''); });
  it('link is encoded', () => expect(whatsappLink('', 'a & b\n$5')).toBe('https://wa.me/?text=a%20%26%20b%0A%245'));
  it('content', () => {
    const d = bank([acct('savings', sched())], [e('opening', 5000, '2026-10-01')]);
    expect(balanceMessage(d, d.children[0], '2026-11-09')).toContain('Savings: $50.00');
    expect(reminderMessage(d, d.children[0], '2026-11-09')).toContain('$20.00 has been due since Nov 6, 2026');
    expect(statementMessage(d, d.children[0], '2026-10')).toContain('End: $50.00');
  });
});
describe('backup', () => {
  it('keeps dates excused in an older backup', () => {
    const old = { ...bank([acct('savings', { ...sched(), skipped: ['2026-11-06'] } as any)], []) };
    expect(readData(JSON.stringify(old))!.accounts[0]).toMatchObject({ skips: [{ date: '2026-11-06', amount: 2000 }] });
  });
  it('round trips and refuses junk', () => {
    const d = bank([acct('savings')], [e('deposit', 1, '2026-01-01')]);
    expect(readData(JSON.stringify(d))).toEqual(d);
    expect(readData(JSON.stringify({ ...d, accounts: [{ ...acct('savings'), bills: [{ amount: 5 }] }] }))).toBeNull();
    for (const bad of ['', '{', '{}', '[]', '{"version":1}', JSON.stringify({ ...d, entries: [{ amount: 1.5, date: '2026-01-01', type: 'deposit' }] })]) expect(readData(bad)).toBeNull();
  });
});
