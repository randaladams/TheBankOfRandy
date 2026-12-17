import { useState } from 'preact/hooks';
import { FREQ_LABEL, showDate, showDay, today } from '../lib/dates';
import { datesDue, moveTo, openDates } from '../lib/bills';
import { changePay, nextPayday, paysOf } from '../lib/pay';
import { accountsOf, balance, isBankSource, signed } from '../lib/ledger';
import { money, moneyInput } from '../lib/money';
import { balanceMessage, reminderMessage, statementMessage, whatsappNumber } from '../lib/messages';
import { allowNotices, isNative, openWhatsApp, shareText } from '../lib/native';
import { change, data } from '../lib/store';
import { DEFAULT_NAME, newId, SOURCES, TYPE_LABEL, TYPES_FOR, type Account, type AccountKind, type Bill, type Child, type Entry, type EntryType, type Frequency, type Pay, type Skip, type SourceId, type Transfer } from '../lib/types';
import { Choice, DangerButton, Field, MoneyField, readAmount, Sheet } from './kit';

type Close = { onClose: () => void };
const NEED_AMOUNT = 'Enter an amount above zero, like 25.00';

export function EntryForm({ childId, accountId, entry, onClose }: Close & { childId: string; accountId?: string; entry?: Entry }) {
  const accounts = accountsOf(data, childId);
  const [acctId, setAcct] = useState(entry?.accountId ?? accountId ?? accounts[0]?.id);
  const acct = accounts.find((a) => a.id === acctId)!;
  const [type, setType] = useState<EntryType>(entry?.type ?? TYPES_FOR[acct.kind][0]);
  const [amount, setAmount] = useState(entry ? moneyInput(entry.amount) : '');
  const [date, setDate] = useState(entry?.date ?? today());
  const [source, setSource] = useState<SourceId | ''>(entry ? entry.source : '');
  const [note, setNote] = useState(entry?.note ?? '');
  const [tried, setTried] = useState(false);
  const cents = readAmount(amount);
  const moves = type !== 'interest' && type !== 'charge' && type !== 'opening' && type !== 'bill';
  const before = balance(data, acctId) - (entry && entry.accountId === acctId ? signed(entry) : 0);
  const after = cents === null ? null : before + signed({ type, amount: cents });

  const save = (e: Event) => {
    e.preventDefault(); setTried(true);
    if (cents === null || !date || (moves && !source)) return;
    const row: Entry = { ...(entry ?? { id: newId() }), accountId: acctId, type, amount: cents, date, source: moves ? (source as SourceId) : entry?.source ?? 'unknown', note: note.trim() };
    change((d) => { const i = d.entries.findIndex((x) => x.id === row.id); if (i >= 0) d.entries[i] = row; else d.entries.push(row); });
    onClose();
  };
  return (
    <Sheet title={entry ? 'Edit entry' : 'Add entry'} onClose={onClose}>
      <form onSubmit={save}>
        {accounts.length > 1 && <Choice label="Account" value={acctId} options={accounts.map((a) => ({ id: a.id, label: a.name }))}
          onPick={(id) => { const k = accounts.find((a) => a.id === id)!.kind; if (k !== acct.kind) setType(TYPES_FOR[k][0]); setAcct(id); }} />}
        <Choice label="What happened" value={type} options={TYPES_FOR[acct.kind].map((t) => ({ id: t, label: TYPE_LABEL[t] }))} onPick={setType} />
        <MoneyField label="Amount" value={amount} onInput={setAmount} error={tried && cents === null ? NEED_AMOUNT : undefined} />
        {moves && <>
          <Choice label={type === 'withdrawal' || type === 'lend' ? 'How you paid it' : 'Where it came from'} value={source} options={SOURCES} onPick={setSource} />
          {tried && !source && <p class="field-error" role="alert">Pick one, so you can trace the money later.</p>}
          {acct.kind === 'savings' && source && isBankSource(source) && <p class="hint">This counts as already in your bank, so don't add a bank transfer for it.</p>}
        </>}
        <Field label="Date" error={tried && !date ? 'Pick a date' : undefined}><input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
        <Field label={type === 'bill' ? "What it's for" : 'Note'}><input value={note} placeholder={type === 'bill' ? 'Like Food or Electric' : 'Optional'} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
        {after !== null && <p class={`result ${after < 0 ? 'warn' : ''}`}>
          {acct.kind === 'savings' ? 'New balance' : 'Will owe'}: <strong>{money(after)}</strong>
          {after < 0 && (acct.kind === 'savings' ? ' This is more than they have saved.' : ' This is more than they owe.')}</p>}
        <button class="btn primary">{entry ? 'Save changes' : 'Save entry'}</button>
      </form>
      {entry && <DangerButton label="Delete entry" confirm="Delete" detail={`Delete this ${money(entry.amount)} entry from ${showDate(entry.date)}? The balance will change.`}
        onConfirm={() => { change((d) => { d.entries = d.entries.filter((x) => x.id !== entry.id); }); onClose(); }} />}
    </Sheet>
  );
}

const DAYS = [...Array.from({ length: 30 }, (_, i) => i + 1), 31];
const ordinal = (n: number) => (n === 31 ? 'Last day' : `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`);
const DayPick = ({ label, value, onPick }: { label: string; value: number; onPick: (n: number) => void }) => (
  <Field label={label}><select value={value} onChange={(e) => onPick(Number(e.currentTarget.value))}>{DAYS.map((n) => <option value={n} key={n}>{ordinal(n)}</option>)}</select></Field>
);

export function ChildForm({ child, onClose, onDeleted }: Close & { child?: Child; onDeleted?: () => void }) {
  const [name, setName] = useState(child?.name ?? '');
  const [phone, setPhone] = useState(child?.phone ?? '');
  const [hasSavings, setSavings] = useState(true);
  const [hasLoan, setLoan] = useState(false);
  const [hasHouse, setHouse] = useState(false);
  const [color, setColor] = useState(child?.color ?? data.children.length % 6);
  const [tried, setTried] = useState(false);
  const was = child?.pays?.[child.pays.length - 1];
  const [payFreq, setPayFreq] = useState<Frequency | ''>(was?.freq ?? '');
  const [payday, setPayday] = useState(was?.anchor ? nextPayday(child!.pays, today())! : today());
  const [day1, setDay1] = useState(was?.days?.[0] ?? 15);
  const [day2, setDay2] = useState(was?.days?.[1] ?? 31);
  const [fixPast, setFixPast] = useState(false);
  const byDate = payFreq === 'weekly' || payFreq === 'biweekly';
  const pay: Pay | null = !payFreq ? null : byDate ? { from: today(), freq: payFreq, anchor: payday }
    : { from: today(), freq: payFreq, days: payFreq === 'monthly' ? [day1] : [day1, day2].sort((a, b) => a - b) };
  const payChanged = !!was && !!pay && (was.freq !== pay.freq || (byDate ? payday !== nextPayday(child!.pays, today()) : String(was.days) !== String(pay.days)));
  const usesPay = !!child && data.accounts.some((a) => a.childId === child.id && (a.split || a.schedule?.freq === 'payday'));
  const payError = !pay && usesPay ? "An account uses their paydays. Change that account's due dates first."
    : byDate && !payday ? 'Pick a payday' : payFreq === 'semimonthly' && day1 === day2 ? 'Pick two different days' : '';
  const pays = !pay ? undefined : was && !payChanged ? child!.pays : changePay(child?.pays, pay, fixPast);
  const clash = data.children.some((c) => c.id !== child?.id && c.name.trim().toLowerCase() === name.trim().toLowerCase());
  const nameError = !name.trim() ? 'Enter a name' : clash ? 'You already have a child with this name' : '';
  const phoneError = phone.trim() && !whatsappNumber(phone) ? 'Enter the full number with area code' : '';
  const save = (e: Event) => {
    e.preventDefault(); setTried(true);
    if (nameError || phoneError || payError) return;
    change((d) => {
      if (child) { Object.assign(d.children.find((c) => c.id === child.id)!, { name: name.trim(), phone: phone.trim(), color, pays }); return; }
      const id = newId();
      d.children.push({ id, name: name.trim(), phone: phone.trim(), color, pays });
      if (hasSavings) d.accounts.push({ id: newId(), childId: id, kind: 'savings', name: 'Savings', schedule: null });
      if (hasLoan) d.accounts.push({ id: newId(), childId: id, kind: 'loan', name: 'Loan', schedule: null });
      if (hasHouse) d.accounts.push({ id: newId(), childId: id, kind: 'house', name: DEFAULT_NAME.house, schedule: null, bills: [], graceDays: 3 });
    });
    onClose();
  };
  return (
    <Sheet title={child ? `Edit ${child.name}` : 'Add a child'} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Name" error={tried ? nameError : undefined}><input value={name} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        <Field label="WhatsApp number" error={tried ? phoneError : undefined} hint="Optional. Without it, you pick the contact in WhatsApp."><input type="tel" value={phone} onInput={(e) => setPhone(e.currentTarget.value)} /></Field>
        <Field label="When they get paid" error={tried ? payError : undefined} hint="Lets you set payments due on payday.">
          <select value={payFreq} onChange={(e) => setPayFreq(e.currentTarget.value as Frequency | '')}>
            <option value="">Not set</option><option value="weekly">Every week</option><option value="biweekly">Every 2 weeks</option>
            <option value="semimonthly">Twice a month</option><option value="monthly">Once a month</option></select></Field>
        {payFreq && <div class="nested">
          {byDate ? <Field label="Next payday"><input type="date" value={payday} onInput={(e) => setPayday(e.currentTarget.value)} /></Field>
            : payFreq === 'monthly' ? <DayPick label="Payday" value={day1} onPick={setDay1} />
            : <div class="grid2"><DayPick label="First payday" value={day1} onPick={setDay1} /><DayPick label="Second payday" value={day2} onPick={setDay2} /></div>}
          {payChanged && <><label class="check"><input type="checkbox" checked={fixPast} onChange={(e) => setFixPast(e.currentTarget.checked)} /> I'm fixing a mistake, so change past due dates too</label>
            {!fixPast && <p class="hint">The new paydays start today. Past due dates stay as they were.</p>}</>}
        </div>}
        <fieldset class="choice"><legend class="field-label">Passbook color</legend><div class="chips">
          {['Navy', 'Oxblood', 'Forest', 'Plum', 'Petrol', 'Umber'].map((c, i) => <button type="button" key={c} class={`swatch cover-${i}`} aria-label={c} aria-pressed={i === color} onClick={() => setColor(i)} />)}</div></fieldset>
        {!child && <fieldset class="choice"><legend class="field-label">Accounts</legend>
          <label class="check"><input type="checkbox" checked={hasSavings} onChange={(e) => setSavings(e.currentTarget.checked)} /> Savings you hold for them</label>
          <label class="check"><input type="checkbox" checked={hasLoan} onChange={(e) => setLoan(e.currentTarget.checked)} /> A loan they owe you</label>
          <label class="check"><input type="checkbox" checked={hasHouse} onChange={(e) => setHouse(e.currentTarget.checked)} /> Their share of house expenses</label></fieldset>}
        <button class="btn primary">{child ? 'Save changes' : 'Add child'}</button>
      </form>
      {child && <DangerButton label={`Delete ${child.name}`} confirm="Delete everything" detail={`Delete ${child.name} with all accounts and history? This can't be undone. Make a backup first if you might want it.`}
        onConfirm={() => {
          change((d) => {
            const ids = new Set(d.accounts.filter((a) => a.childId === child.id).map((a) => a.id));
            d.children = d.children.filter((c) => c.id !== child.id); d.accounts = d.accounts.filter((a) => !ids.has(a.id)); d.entries = d.entries.filter((e) => !ids.has(e.accountId));
          }); onDeleted?.(); onClose();
        }} />}
    </Sheet>
  );
}

export function AccountForm({ childId, account, onClose, onDeleted }: Close & { childId: string; account?: Account; onDeleted?: () => void }) {
  const s = account?.schedule;
  const child = data.children.find((c) => c.id === childId)!, pays = child.pays;
  const payNow = nextPayday(pays, today());
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'loan');
  const [name, setName] = useState(account?.name ?? '');
  const [on, setOn] = useState(!!s);
  const [amount, setAmount] = useState(s ? moneyInput(s.amount) : '');
  const [freq, setFreq] = useState<Frequency | 'payday'>(s?.freq ?? (payNow ? 'payday' : 'monthly'));
  const [start, setStart] = useState(s?.start ?? (payNow && account?.kind !== 'house' && account ? payNow : today()));
  const [onPay, setOnPay] = useState<'bill' | 'pay'>(account ? (account.split ? 'pay' : 'bill') : payNow ? 'pay' : 'bill');
  const payFreq = pays?.[pays.length - 1]?.freq;
  const [split, setSplit] = useState<1 | 2 | 4>(account?.split ?? (payFreq === 'monthly' ? 1 : payFreq === 'weekly' ? 4 : 2));
  const [grace, setGrace] = useState(String(s?.graceDays ?? account?.graceDays ?? 3));
  const [bills, setBills] = useState(['Rent', 'Phones', 'Food'].map((n) => ({ name: n, amount: '' })));
  const [tried, setTried] = useState(false);
  const [loanAmount, setLoanAmount] = useState('');
  const cents = readAmount(amount), g = /^\d{1,2}$/.test(grace.trim()) ? Number(grace) : null;
  const loanCents = loanAmount.trim() ? readAmount(loanAmount) : 0;
  const house = kind === 'house', newHouse = house && !account;
  const typed = newHouse ? bills.filter((b) => b.amount.trim()) : [];
  const billsOk = typed.every((b) => b.name.trim() && readAmount(b.amount) !== null);
  const setBill = (i: number, p: Partial<{ name: string; amount: string }>) => setBills(bills.map((b, n) => (n === i ? { ...b, ...p } : b)));
  const monthly = newHouse ? typed.reduce((n, b) => n + (readAmount(b.amount) ?? 0), 0) : (account?.bills ?? []).reduce((n, b) => n + b.amount, 0);
  const word = kind === 'loan' ? 'payment' : 'deposit';
  const save = async (e: Event) => {
    e.preventDefault(); setTried(true);
    if (on && (cents === null || g === null || !start)) return;
    if (!account && kind === 'loan' && loanCents === null) return;
    if (house && (g === null || (typed.length > 0 && (!billsOk || !start)))) return;
    const schedule = on && !house ? { amount: cents!, freq, start, graceDays: g! } : null;
    const finalName = name.trim() || DEFAULT_NAME[kind];
    const extra = house ? { graceDays: g!, split: onPay === 'pay' && payNow ? split : undefined } : {};
    const firstSchedule = (on || typed.length > 0) && !data.settings.notify && !data.accounts.some((a) => a.schedule || a.bills?.length);
    change((d) => {
      if (account) Object.assign(d.accounts.find((a) => a.id === account.id)!, { name: finalName, schedule, ...extra });
      else {
        const id = newId();
        d.accounts.push({ id, childId, kind, name: finalName, schedule, ...extra,
          ...(house ? { bills: typed.map((b): Bill => ({ id: newId(), name: b.name.trim(), amount: readAmount(b.amount)!, day: Number(start.slice(8)), next: start })) } : {}) });
        if (kind === 'loan' && loanCents) d.entries.push({ id: newId(), accountId: id, type: 'opening', amount: loanCents, date: today(), source: 'unknown', note: '' });
      }
    });
    onClose();
    if (firstSchedule && await allowNotices()) change((d) => { d.settings.notify = true; });
  };
  return (
    <Sheet title={account ? `Edit ${account.name}` : 'Add an account'} onClose={onClose}>
      <form onSubmit={save}>
        {!account && <Choice label="Kind" value={kind} options={[{ id: 'loan', label: 'Loan they owe you' }, { id: 'house', label: 'Monthly house expenses' }, { id: 'savings', label: 'Savings you hold' }]} onPick={setKind} />}
        <Field label="Name"><input value={name} placeholder={kind === 'loan' ? 'Loan, or something like Car' : DEFAULT_NAME[kind]} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        {!account && kind === 'loan' && <MoneyField label="Owed today" value={loanAmount} onInput={setLoanAmount} hint="Leave empty if you'll import the history." error={tried && loanCents === null ? NEED_AMOUNT : undefined} />}
        {newHouse && <>
          <fieldset class="choice"><legend class="field-label">Their monthly share</legend>
            <p class="hint">Leave out any that don't apply. You can correct a single month later.</p>
            <div class="bill-rows">{bills.map((b, i) => (
              <div class="bill-row" key={i}>
                <input aria-label={`Expense ${i + 1} name`} value={b.name} placeholder="Name" onInput={(e) => setBill(i, { name: e.currentTarget.value })} />
                <span class="money-input"><span aria-hidden="true">$</span><input aria-label={`${b.name || `Expense ${i + 1}`} amount`} inputMode="decimal" autocomplete="off" placeholder="0.00" value={b.amount} onInput={(e) => setBill(i, { amount: e.currentTarget.value })} /></span>
              </div>))}</div>
            <button type="button" class="plain" onClick={() => setBills([...bills, { name: '', amount: '' }])}>Add another expense</button>
            {tried && !billsOk && <p class="field-error" role="alert">Each expense needs a name and an amount like 25.00.</p>}
          </fieldset>
          <Field label="First due date" hint="You can give each expense its own day later."><input type="date" value={start} onInput={(e) => setStart(e.currentTarget.value)} /></Field>
          <PastNote bills={billsOk ? typed.map((b) => readAmount(b.amount)!) : []} start={start} />
        </>}
        {house && (payNow ? <>
          <Choice label="When they pay" value={onPay} options={[{ id: 'pay', label: 'On their paydays' }, { id: 'bill', label: "On each bill's due date" }]} onPick={setOnPay} />
          {onPay === 'pay' && <>
            <Choice label="Each payday they pay" value={String(split) as '1' | '2' | '4'} options={[{ id: '1', label: 'All of it' }, { id: '2', label: 'Half' }, { id: '4', label: 'A quarter' }]} onPick={(v) => setSplit(Number(v) as 1 | 2 | 4)} />
            <p class="hint">{split === 1 ? 'Each bill is due on the first payday after it is added.' : `Each bill is split over the ${split} paydays after it is added.`}{monthly > 0 && ` With ${money(monthly)} a month, that's ${split === 1 ? '' : 'about '}${money(Math.ceil(monthly / split))} a payday.`}</p></>}
        </> : <p class="hint">To split these over paydays, first edit {child.name} and set when they get paid.</p>)}
        {house && <Field label="Days allowed before it's late" error={tried && g === null ? 'Enter a number from 0 to 99' : undefined}><input inputMode="numeric" value={grace} onInput={(e) => setGrace(e.currentTarget.value)} /></Field>}
        {!house && <label class="check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.currentTarget.checked)} /> They should make a regular {word}</label>}
        {on && !house && <div class="nested">
          <MoneyField label={freq === 'payday' ? `${word === 'payment' ? 'Payment' : 'Deposit'} each payday` : `Each ${word}`} value={amount} onInput={setAmount} error={tried && cents === null ? NEED_AMOUNT : undefined} hint={freq === 'payday' ? 'If they pay half of a monthly amount each time, enter the half.' : !payNow ? `To use paydays, first edit ${child.name} and set when they get paid.` : undefined} />
          <Field label="How often"><select value={freq} onChange={(e) => { const f = e.currentTarget.value as Frequency | 'payday'; setFreq(f); if (f === 'payday') setStart(payNow!); }}>{Object.entries(FREQ_LABEL).filter(([id]) => id !== 'payday' || payNow).map(([id, l]) => <option value={id} key={id}>{l}</option>)}</select></Field>
          <Field label="First due date" hint="Late tracking starts here. Earlier history isn't judged."><input type="date" value={start} onInput={(e) => setStart(e.currentTarget.value)} /></Field>
          <Field label="Days allowed before it's late" error={tried && g === null ? 'Enter a number from 0 to 99' : undefined}><input inputMode="numeric" value={grace} onInput={(e) => setGrace(e.currentTarget.value)} /></Field>
        </div>}
        <button class="btn primary">{account ? 'Save changes' : 'Add account'}</button>
      </form>
      {account && <DangerButton label="Delete account" confirm="Delete account" detail={`Delete ${account.name} and all its entries? This can't be undone.`}
        onConfirm={() => { change((d) => { d.accounts = d.accounts.filter((a) => a.id !== account.id); d.entries = d.entries.filter((e) => e.accountId !== account.id); }); onDeleted?.(); onClose(); }} />}
    </Sheet>
  );
}

/** Warns before a past date fills in months of bills at once. */
function PastNote({ bills, start }: { bills: number[]; start: string }) {
  const n = start ? datesDue({ next: start, day: Number(start.slice(8)) }, today()).length : 0;
  if (!n || !bills.length) return null;
  const total = bills.reduce((x, y) => x + y, 0) * n;
  return <p class="result">Saving adds {n === 1 ? "this month's bill" : `${n} months of bills`} now: <strong>{money(total)}</strong></p>;
}

export function BillForm({ account, bill, onClose }: Close & { account: Account; bill?: Bill }) {
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? moneyInput(bill.amount) : '');
  const [date, setDate] = useState(bill?.next ?? today());
  const [tried, setTried] = useState(false);
  const cents = readAmount(amount);
  const save = (e: Event) => {
    e.preventDefault(); setTried(true);
    if (!name.trim() || cents === null || !date) return;
    // An untouched date keeps its original day, so a bill due on the 31st survives February.
    const day = bill && date === bill.next ? bill.day : Number(date.slice(8));
    change((d) => {
      const a = d.accounts.find((x) => x.id === account.id)!;
      const row: Bill = { id: bill?.id ?? newId(), name: name.trim(), amount: cents, day, next: date };
      a.bills = bill ? (a.bills ?? []).map((b) => (b.id === bill.id ? row : b)) : [...(a.bills ?? []), row];
    });
    onClose();
  };
  return (
    <Sheet title={bill ? `Edit ${bill.name}` : 'Add a monthly expense'} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Name" error={tried && !name.trim() ? 'Enter a name' : undefined}><input value={name} placeholder="Like Rent, Phones or Food" onInput={(e) => setName(e.currentTarget.value)} /></Field>
        <MoneyField label="Their share each month" value={amount} onInput={setAmount} error={tried && cents === null ? NEED_AMOUNT : undefined} hint={bill ? 'Changes future months only. To correct a past month, tap it in the history.' : undefined} />
        <Field label={bill ? 'Next due date' : 'First due date'} hint="It repeats on this day every month." error={tried && !date ? 'Pick a date' : undefined}><input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
        <PastNote bills={cents === null ? [] : [cents]} start={date} />
        <button class="btn primary">{bill ? 'Save changes' : 'Add expense'}</button>
      </form>
      {bill && <DangerButton label={`Stop ${bill.name}`} confirm="Stop it" detail={`Stop adding ${bill.name} each month? Bills already in the history stay there.`}
        onConfirm={() => { change((d) => { const a = d.accounts.find((x) => x.id === account.id)!; a.bills = (a.bills ?? []).filter((b) => b.id !== bill.id); }); onClose(); }} />}
    </Sheet>
  );
}

export function SkipForm({ account, date: picked, onClose }: Close & { account: Account; date?: string }) {
  const pays = paysOf(data, account), now = today(), house = account.kind === 'house';
  const dates = openDates(account, data.entries, now, pays, 4);
  const [date, setDate] = useState((dates.find((x) => x.date === picked) ?? dates[0]).date);
  const [to, setTo] = useState(moveTo(account, date, now, pays));
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const amount = dates.find((x) => x.date === date)!.amount;
  const toError = house && !(to > date && to >= now) ? 'Pick a later day' : '';
  const save = (e: Event) => {
    e.preventDefault(); setTried(true);
    if (toError) return;
    const row: Skip = { id: newId(), date, amount, note: note.trim(), ...(house ? { to } : {}) };
    change((d) => { const a = d.accounts.find((x) => x.id === account.id)!; a.skips = [...(a.skips ?? []), row]; });
    onClose();
  };
  return (
    <Sheet title="Skip a payment" onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Which one"><select value={date} onChange={(e) => { setDate(e.currentTarget.value); setTo(moveTo(account, e.currentTarget.value, now, pays)); }}>
          {dates.map((x) => <option value={x.date} key={x.date}>{showDay(x.date)}: {money(x.amount)}{x.late ? ' (late)' : ''}</option>)}</select></Field>
        {house ? <Field label="Now due" error={tried ? toError : undefined} hint={`They still owe this ${money(amount)}. It's added to whatever else is due that day.`}><input type="date" value={to} onInput={(e) => setTo(e.currentTarget.value)} /></Field>
          : <p class="hint">{account.kind === 'loan' ? "What they owe doesn't change, so the loan takes longer to pay off." : "Their savings don't change, and this deposit won't count as late."}</p>}
        <Field label="Why"><input value={note} placeholder="Optional" onInput={(e) => setNote(e.currentTarget.value)} /></Field>
        <button class="btn primary">Skip this payment</button>
      </form>
    </Sheet>
  );
}

export function TransferForm({ transfer, onClose }: Close & { transfer?: Transfer }) {
  const [direction, setDir] = useState(transfer?.direction ?? 'toBank');
  const [moneyOf, setMoney] = useState(transfer?.money ?? 'savings');
  const [amount, setAmount] = useState(transfer ? moneyInput(transfer.amount) : '');
  const [date, setDate] = useState(transfer?.date ?? today());
  const [source, setSource] = useState<SourceId>(transfer?.source ?? 'cash');
  const [note, setNote] = useState(transfer?.note ?? '');
  const [tried, setTried] = useState(false);
  const cents = readAmount(amount);
  const save = (e: Event) => {
    e.preventDefault(); setTried(true);
    if (cents === null || !date) return;
    const row: Transfer = { id: transfer?.id ?? newId(), date, amount: cents, direction, money: moneyOf, source, note: note.trim() };
    change((d) => { const i = d.transfers.findIndex((x) => x.id === row.id); if (i >= 0) d.transfers[i] = row; else d.transfers.push(row); });
    onClose();
  };
  return (
    <Sheet title={transfer ? 'Edit transfer' : 'Add bank transfer'} onClose={onClose}>
      <form onSubmit={save}>
        <Choice label="Direction" value={direction} options={[{ id: 'toBank', label: 'Into my bank' }, { id: 'fromBank', label: 'Out of my bank' }]} onPick={setDir} />
        <Choice label="Whose money" value={moneyOf} options={[{ id: 'savings', label: "The kids' savings" }, { id: 'loans', label: 'Payments they made to me' }]} onPick={setMoney} />
        <MoneyField label="Amount" value={amount} onInput={setAmount} error={tried && cents === null ? NEED_AMOUNT : undefined} />
        <Choice label={direction === 'toBank' ? 'Moved from' : 'Moved to'} value={source} options={SOURCES.filter((s) => !isBankSource(s.id))} onPick={setSource} />
        <Field label="Date"><input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
        <Field label="Note"><input value={note} placeholder="Optional" onInput={(e) => setNote(e.currentTarget.value)} /></Field>
        <button class="btn primary">{transfer ? 'Save changes' : 'Save transfer'}</button>
      </form>
      {transfer && <DangerButton label="Delete transfer" confirm="Delete" detail={`Delete this ${money(transfer.amount)} transfer?`}
        onConfirm={() => { change((d) => { d.transfers = d.transfers.filter((x) => x.id !== transfer.id); }); onClose(); }} />}
    </Sheet>
  );
}

export function MessageForm({ child, onClose, first }: Close & { child: Child; first?: 'reminder' }) {
  const now = today();
  const reminder = reminderMessage(data, child, now);
  type Kind = 'balance' | 'reminder' | 'statement';
  const make = (k: Kind) => (k === 'reminder' ? reminder ?? '' : k === 'statement' ? statementMessage(data, child, now.slice(0, 7)) : balanceMessage(data, child, now));
  const start: Kind = first === 'reminder' && reminder ? 'reminder' : 'balance';
  const [kind, setKind] = useState<Kind>(start);
  const [text, setText] = useState(() => make(start));
  const [info, setInfo] = useState('');
  const options: { id: Kind; label: string }[] = [{ id: 'balance', label: 'Balances' }, ...(reminder ? [{ id: 'reminder' as const, label: 'Reminder' }] : []), { id: 'statement', label: "This month's statement" }];
  return (
    <Sheet title={`Message ${child.name}`} onClose={onClose}>
      <Choice label="Send" value={kind} options={options} onPick={(k) => { setKind(k); setText(make(k)); }} />
      <Field label="Message" hint="You can change it here before it opens in WhatsApp."><textarea rows={8} value={text} onInput={(e) => setText(e.currentTarget.value)} /></Field>
      {!whatsappNumber(child.phone) && <p class="hint">No number saved for {child.name}, so WhatsApp will ask who to send it to.</p>}
      <button type="button" class="btn primary" disabled={!text.trim()} onClick={() => openWhatsApp(child.phone, text).catch(() => setInfo("WhatsApp didn't open. Check that it's installed, or use another app."))}>Open in WhatsApp</button>
      <button type="button" class="btn" disabled={!text.trim()} onClick={async () => { const r = await shareText(text); setInfo(r === 'copied' ? 'Message copied.' : r === 'failed' ? "Couldn't share the message. Press and hold the text to copy it." : ''); }}>{isNative ? 'Use another app' : 'Share or copy'}</button>
      {info && <p class="hint" role="status">{info}</p>}
    </Sheet>
  );
}
