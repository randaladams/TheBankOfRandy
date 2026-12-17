import { useState } from 'preact/hooks';
import { FREQ_LABEL, showDate, today } from '../lib/dates';
import { accountsOf, balance, isBankSource, signed } from '../lib/ledger';
import { money, moneyInput } from '../lib/money';
import { balanceMessage, reminderMessage, statementMessage, whatsappNumber } from '../lib/messages';
import { allowNotices, isNative, openWhatsApp, shareText } from '../lib/native';
import { change, data } from '../lib/store';
import { newId, SOURCES, TYPE_LABEL, TYPES_FOR, type Account, type AccountKind, type Child, type Entry, type EntryType, type Frequency, type SourceId, type Transfer } from '../lib/types';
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
  const moves = type !== 'interest' && type !== 'charge' && type !== 'opening';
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
        <Field label="Note"><input value={note} placeholder="Optional" onInput={(e) => setNote(e.currentTarget.value)} /></Field>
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

export function ChildForm({ child, onClose, onDeleted }: Close & { child?: Child; onDeleted?: () => void }) {
  const [name, setName] = useState(child?.name ?? '');
  const [phone, setPhone] = useState(child?.phone ?? '');
  const [hasSavings, setSavings] = useState(true);
  const [hasLoan, setLoan] = useState(false);
  const [color, setColor] = useState(child?.color ?? data.children.length % 6);
  const [tried, setTried] = useState(false);
  const clash = data.children.some((c) => c.id !== child?.id && c.name.trim().toLowerCase() === name.trim().toLowerCase());
  const nameError = !name.trim() ? 'Enter a name' : clash ? 'You already have a child with this name' : '';
  const phoneError = phone.trim() && !whatsappNumber(phone) ? 'Enter the full number with area code' : '';
  const save = (e: Event) => {
    e.preventDefault(); setTried(true);
    if (nameError || phoneError) return;
    change((d) => {
      if (child) { Object.assign(d.children.find((c) => c.id === child.id)!, { name: name.trim(), phone: phone.trim(), color }); return; }
      const id = newId();
      d.children.push({ id, name: name.trim(), phone: phone.trim(), color });
      if (hasSavings) d.accounts.push({ id: newId(), childId: id, kind: 'savings', name: 'Savings', schedule: null });
      if (hasLoan) d.accounts.push({ id: newId(), childId: id, kind: 'loan', name: 'Loan', schedule: null });
    });
    onClose();
  };
  return (
    <Sheet title={child ? `Edit ${child.name}` : 'Add a child'} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Name" error={tried ? nameError : undefined}><input value={name} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        <Field label="WhatsApp number" error={tried ? phoneError : undefined} hint="Optional. Without it, you pick the contact in WhatsApp."><input type="tel" value={phone} onInput={(e) => setPhone(e.currentTarget.value)} /></Field>
        <fieldset class="choice"><legend class="field-label">Passbook color</legend><div class="chips">
          {['Navy', 'Oxblood', 'Forest', 'Plum', 'Petrol', 'Umber'].map((c, i) => <button type="button" key={c} class={`swatch cover-${i}`} aria-label={c} aria-pressed={i === color} onClick={() => setColor(i)} />)}</div></fieldset>
        {!child && <fieldset class="choice"><legend class="field-label">Accounts</legend>
          <label class="check"><input type="checkbox" checked={hasSavings} onChange={(e) => setSavings(e.currentTarget.checked)} /> Savings you hold for them</label>
          <label class="check"><input type="checkbox" checked={hasLoan} onChange={(e) => setLoan(e.currentTarget.checked)} /> A loan they owe you</label></fieldset>}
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
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'loan');
  const [name, setName] = useState(account?.name ?? '');
  const [on, setOn] = useState(!!s);
  const [amount, setAmount] = useState(s ? moneyInput(s.amount) : '');
  const [freq, setFreq] = useState<Frequency>(s?.freq ?? 'monthly');
  const [start, setStart] = useState(s?.start ?? today());
  const [grace, setGrace] = useState(String(s?.graceDays ?? 3));
  const [tried, setTried] = useState(false);
  const [loanAmount, setLoanAmount] = useState('');
  const cents = readAmount(amount), g = /^\d{1,2}$/.test(grace.trim()) ? Number(grace) : null;
  const loanCents = loanAmount.trim() ? readAmount(loanAmount) : 0;
  const word = kind === 'loan' ? 'payment' : 'deposit';
  const save = async (e: Event) => {
    e.preventDefault(); setTried(true);
    if (on && (cents === null || g === null || !start)) return;
    if (!account && kind === 'loan' && loanCents === null) return;
    const schedule = on ? { amount: cents!, freq, start, graceDays: g!, skipped: s?.skipped ?? [] } : null;
    const finalName = name.trim() || (kind === 'loan' ? 'Loan' : 'Savings');
    const firstSchedule = on && !data.settings.notify && !data.accounts.some((a) => a.schedule);
    change((d) => {
      if (account) Object.assign(d.accounts.find((a) => a.id === account.id)!, { name: finalName, schedule });
      else {
        const id = newId();
        d.accounts.push({ id, childId, kind, name: finalName, schedule });
        if (kind === 'loan' && loanCents) d.entries.push({ id: newId(), accountId: id, type: 'opening', amount: loanCents, date: today(), source: 'unknown', note: '' });
      }
    });
    onClose();
    if (firstSchedule && await allowNotices()) change((d) => { d.settings.notify = true; });
  };
  return (
    <Sheet title={account ? `Edit ${account.name}` : 'Add an account'} onClose={onClose}>
      <form onSubmit={save}>
        {!account && <Choice label="Kind" value={kind} options={[{ id: 'loan', label: 'Loan they owe you' }, { id: 'savings', label: 'Savings you hold' }]} onPick={setKind} />}
        <Field label="Name"><input value={name} placeholder={kind === 'loan' ? 'Loan, or something like Car' : 'Savings'} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        {!account && kind === 'loan' && <MoneyField label="Owed today" value={loanAmount} onInput={setLoanAmount} hint="Leave empty if you'll import the history." error={tried && loanCents === null ? NEED_AMOUNT : undefined} />}
        <label class="check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.currentTarget.checked)} /> They should make a regular {word}</label>
        {on && <div class="nested">
          <MoneyField label={`Each ${word}`} value={amount} onInput={setAmount} error={tried && cents === null ? NEED_AMOUNT : undefined} />
          <Field label="How often"><select value={freq} onChange={(e) => setFreq(e.currentTarget.value as Frequency)}>{Object.entries(FREQ_LABEL).map(([id, l]) => <option value={id} key={id}>{l}</option>)}</select></Field>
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
        <Choice label="Whose money" value={moneyOf} options={[{ id: 'savings', label: "The kids' savings" }, { id: 'loans', label: 'Loan payments I received' }]} onPick={setMoney} />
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
