import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { readData } from '../lib/backup';
import { openDates, owedItems, standing, type Standing } from '../lib/bills';
import { FREQ_LABEL, showDate, showDay, today } from '../lib/dates';
import { accountsOf, balance, childTotals, entriesOf, holdings, loanProgress, signed, withRunning } from '../lib/ledger';
import { money } from '../lib/money';
import { nextPayday, paysOf } from '../lib/pay';
import { allowNotices, isNative, onBackAndResume, shareFile } from '../lib/native';
import { evaluate, type DueStatus } from '../lib/schedule';
import { change, nudge, replaceAll, saveError, status, useBank } from '../lib/store';
import { emptyData, entryTitle, sourceLabel, type Account, type BankData, type Bill, type Child, type Entry, type Transfer } from '../lib/types';
import { AccountForm, BillForm, ChildForm, EntryForm, MessageForm, SkipForm, TransferForm } from './forms';
import { ImportScreen } from './import';
import { DangerButton, Field } from './kit';

type Route = { at: 'kids' | 'bank' | 'more' | 'import' } | { at: 'child' | 'account'; id: string };
type Open =
  | { form: 'entry'; childId: string; accountId?: string; entry?: Entry }
  | { form: 'child'; child?: Child } | { form: 'account'; childId: string; account?: Account } | { form: 'bill'; account: Account; bill?: Bill } | { form: 'skip'; account: Account; date?: string }
  | { form: 'transfer'; transfer?: Transfer } | { form: 'message'; child: Child; first?: 'reminder' } | null;

export function BankApp({ banner }: { banner?: ComponentChildren }) {
  const d = useBank();
  const [stack, setStack] = useState<Route[]>([{ at: 'kids' }]);
  const [open, setOpen] = useState<Open>(null);
  const live = useRef({ stack, open }); live.current = { stack, open };
  const here = stack[stack.length - 1];
  const go = (r: Route) => { setStack((s) => [...s, r]); scrollTo(0, 0); };
  const back = () => { setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)); scrollTo(0, 0); };
  const tab = (at: 'kids' | 'bank' | 'more') => { setStack(at === 'kids' ? [{ at }] : [{ at: 'kids' }, { at }]); scrollTo(0, 0); };
  useEffect(() => onBackAndResume(() => {
    if (live.current.open) { setOpen(null); return true; }
    if (live.current.stack.length > 1) { back(); return true; }
    return false;
  }, nudge), []);

  if (status === 'loading') return null;
  if (status === 'broken') return <Broken />;
  const close = () => setOpen(null);
  const child = here.at === 'child' ? d.children.find((c) => c.id === here.id) : undefined;
  const account = here.at === 'account' ? d.accounts.find((a) => a.id === here.id) : undefined;
  const tabNow = here.at === 'bank' ? 'bank' : here.at === 'more' || here.at === 'import' ? 'more' : 'kids';
  return (
    <>
      {banner}
      {saveError && <p class="save-error" role="alert">{saveError}</p>}
      <main>
        {here.at === 'kids' && <Kids d={d} go={go} open={setOpen} />}
        {child && <ChildScreen d={d} child={child} go={go} back={back} open={setOpen} />}
        {account && <AccountScreen d={d} account={account} back={back} open={setOpen} />}
        {here.at === 'bank' && <BankScreen d={d} open={setOpen} />}
        {here.at === 'more' && <More d={d} go={go} />}
        {here.at === 'import' && <><Top title="Import history" back={back} /><ImportScreen onDone={() => tab('kids')} /></>}
      </main>
      <nav class="tabs" aria-label="Main">{([['kids', 'Kids'], ['bank', 'Bank'], ['more', 'More']] as const).map(([id, l]) =>
        <button key={id} aria-current={tabNow === id ? 'page' : undefined} onClick={() => tab(id)}>{l}</button>)}</nav>
      {open?.form === 'entry' && <EntryForm {...open} onClose={close} />}
      {open?.form === 'child' && <ChildForm child={open.child} onClose={close} onDeleted={() => tab('kids')} />}
      {open?.form === 'account' && <AccountForm {...open} onClose={close} onDeleted={back} />}
      {open?.form === 'bill' && <BillForm {...open} onClose={close} />}
      {open?.form === 'skip' && <SkipForm {...open} onClose={close} />}
      {open?.form === 'transfer' && <TransferForm {...open} onClose={close} />}
      {open?.form === 'message' && <MessageForm {...open} onClose={close} />}
    </>
  );
}

const Top = ({ title, back, children }: { title: string; back?: () => void; children?: ComponentChildren }) => (
  <header class="top">{back && <button class="plain" onClick={back}>Back</button>}<h1>{title}</h1>{children}</header>
);

/** The fine engraved rosette printed on banknotes and passbook covers. */
function Rosette() {
  const pts = Array.from({ length: 18 }, (_, i) => i * 10);
  return <svg class="rosette" viewBox="-100 -100 200 200" aria-hidden="true">{pts.map((r) => <ellipse key={r} rx="96" ry="38" transform={`rotate(${r})`} />)}</svg>;
}

function behindOf(d: BankData, childId: string) {
  return accountsOf(d, childId).reduce((n, a) => n + (standing(a, d.entries, today(), paysOf(d, a))?.behind ?? 0), 0);
}

function Kids({ d, go, open }: { d: BankData; go: (r: Route) => void; open: (o: Open) => void }) {
  const h = holdings(d);
  if (!d.children.length) return (
    <><Top title={d.settings.bankName} />
      <section class="panel"><h2>Open the first passbook</h2><p>Add a child, or bring in the history you already keep in Google Sheets.</p>
        <button class="btn primary" onClick={() => open({ form: 'child' })}>Add a child</button>
        <button class="btn" onClick={() => go({ at: 'import' })}>Import from Google Sheets</button></section></>
  );
  return (
    <><Top title={d.settings.bankName} />
      <p class="summary">You're holding <strong>{money(h.held)}</strong> for the kids, and they owe you <strong>{money(h.owed)}</strong>.</p>
      <ul class="books">{d.children.map((c) => {
        const t = childTotals(d, c.id), late = behindOf(d, c.id), accts = accountsOf(d, c.id);
        return (
          <li key={c.id}><button class={`book cover-${c.color}`} onClick={() => go({ at: 'child', id: c.id })}>
            <Rosette />
            <span class="book-name">{c.name}</span>
            <span class="book-figures">
              {accts.some((a) => a.kind === 'savings') && <span><small>Saved</small>{money(t.savings)}</span>}
              {accts.some((a) => a.kind === 'loan') && <span><small>Owes</small>{money(t.loans)}</span>}
              {accts.some((a) => a.kind === 'house') && <span><small>House</small>{money(t.house)}</span>}
              {!accts.length && <span><small>No accounts yet</small></span>}
            </span>
            {late > 0 && <span class="stamp">Late {money(late)}</span>}
          </button></li>);
      })}</ul>
      <button class="btn" onClick={() => open({ form: 'child' })}>Add a child</button></>
  );
}

function ScheduleLine({ st }: { st: Standing | null }) {
  if (!st) return null;
  return (
    <p class="sched">
      {st.behind > 0 && <strong class="late">{money(st.behind)} late since {showDate(st.lateSince!, false)}. </strong>}
      {st.next ? `${money(st.next.amount)} due ${showDate(st.next.date, false)}.` : st.behind ? '' : 'Nothing due.'}
    </p>
  );
}

function ChildScreen({ d, child, go, back, open }: { d: BankData; child: Child; go: (r: Route) => void; back: () => void; open: (o: Open) => void }) {
  const accts = accountsOf(d, child.id);
  const payday = nextPayday(child.pays, today());
  const dueThen = payday ? accts.flatMap((a) => openDates(a, d.entries, today(), child.pays)).filter((x) => x.date === payday).reduce((n, x) => n + x.amount, 0) : 0;
  return (
    <><header class={`cover cover-${child.color}`}><Rosette />
        <div class="cover-bar"><button class="plain" onClick={back}>Back</button><button class="plain" onClick={() => open({ form: 'child', child })}>Edit</button></div>
        <h1>{child.name}</h1>
        {payday && <p class="cover-note">Next payday {showDay(payday)}{dueThen > 0 && <>: <strong>{money(dueThen)}</strong> due</>}</p>}</header>
      <div class="row actions">
        {accts.length > 0 && <button class="btn primary" onClick={() => open({ form: 'entry', childId: child.id })}>Add entry</button>}
        {accts.length > 0 && <button class="btn" onClick={() => open({ form: 'message', child, first: behindOf(d, child.id) > 0 ? 'reminder' : undefined })}>WhatsApp</button>}
      </div>
      {accts.map((a) => {
        const st = standing(a, d.entries, today(), paysOf(d, a)), p = a.kind === 'loan' ? loanProgress(d, a) : null, recent = entriesOf(d, a.id).reverse().slice(0, 3);
        return (
          <section class="panel" key={a.id}>
            <button class="acct" onClick={() => go({ at: 'account', id: a.id })}>
              <span>{a.name}<small>{a.kind === 'savings' ? 'You hold' : 'Owes you'}</small></span><strong class="figure">{money(balance(d, a.id))}</strong></button>
            {p && p.lent > 0 && <><progress max={p.lent} value={Math.min(p.paid, p.lent)} aria-label="Loan paid" /><p class="hint">{money(p.paid)} paid of {money(p.lent)}</p></>}
            <ScheduleLine st={st} />
            {!!a.skips?.length && <p class="hint">{a.skips.length} skipped {a.skips.length === 1 ? 'payment' : 'payments'}</p>}
            <ul class="lines">{recent.map((e) => <EntryLine key={e.id} e={e} owes={a.kind !== 'savings'} onOpen={() => open({ form: 'entry', childId: child.id, entry: e })} />)}</ul>
            <button class="plain" onClick={() => go({ at: 'account', id: a.id })}>{recent.length ? `See all ${a.name.toLowerCase()} history` : 'Open account'}</button>
          </section>);
      })}
      <button class="btn" onClick={() => open({ form: 'account', childId: child.id })}>Add an account</button></>
  );
}

function EntryLine({ e, after, owes, onOpen }: { e: Entry; after?: number; owes: boolean; onOpen: () => void }) {
  const v = signed(e);
  return (
    <li><button class="entry" onClick={onOpen}>
      <span>{entryTitle(e)}<small>{showDate(e.date)}{e.source !== 'unknown' && `, ${sourceLabel(e.source)}`}{e.note && e.type !== 'bill' && `, ${e.note}`}</small></span>
      <span class="amt"><b class={e.type === 'payment' || (v > 0 && !owes) ? 'plus' : 'minus'}>{v > 0 ? '+' : ''}{money(v)}</b>{after !== undefined && <small>{money(after)}</small>}</span>
    </button></li>
  );
}

const DUE_LABEL: Record<DueStatus, string> = { onTime: 'On time', paidLate: 'Paid late', partial: 'Partly paid', missed: 'Late', due: 'Due now', upcoming: 'Coming up', skipped: 'Skipped' };

function AccountScreen({ d, account: a, back, open }: { d: BankData; account: Account; back: () => void; open: (o: Open) => void }) {
  const child = d.children.find((c) => c.id === a.childId)!;
  const st = evaluate(a, d.entries, today(), paysOf(d, a));
  const rows = withRunning(entriesOf(d, a.id)).reverse();
  const [all, setAll] = useState(false);
  const dues = st ? [...st.dues].reverse() : [];
  const canSkip = openDates(a, d.entries, today(), paysOf(d, a)).length > 0;
  return (
    <><header class={`cover cover-${child.color}`}><Rosette />
        <div class="cover-bar"><button class="plain" onClick={back}>Back</button><button class="plain" onClick={() => open({ form: 'account', childId: child.id, account: a })}>Edit</button></div>
        <h1>{child.name}'s {a.name.toLowerCase()}</h1><p class="cover-figure">{money(balance(d, a.id))}</p></header>
      <div class="row actions"><button class="btn primary" onClick={() => open({ form: 'entry', childId: child.id, accountId: a.id })}>Add entry</button>
        {canSkip && <button class="btn" onClick={() => open({ form: 'skip', account: a })}>Skip a payment</button>}</div>
      {a.kind === 'house' ? <Bills d={d} a={a} open={open} /> : <section class="panel"><h2>Regular {a.kind === 'loan' ? 'payments' : 'deposits'}</h2>
        {a.schedule && st ? <>
          <p>{money(a.schedule.amount)}, {FREQ_LABEL[a.schedule.freq].toLowerCase()}. Late after {a.schedule.graceDays} {a.schedule.graceDays === 1 ? 'day' : 'days'}.</p>
          <ScheduleLine st={standing(a, d.entries, today(), paysOf(d, a))} />
          <ul class="lines">{dues.slice(0, all ? undefined : 4).map((x) => (
            <li key={x.date}><span>{showDate(x.date)}{x.status !== 'skipped' && <small>{money(x.paid)} of {money(x.amount)}</small>}</span>
              <span class="amt"><b class={`due ${x.status}`}>{DUE_LABEL[x.status]}</b>
                {(x.status === 'missed' || x.status === 'partial') && <button class="plain small" onClick={() => open({ form: 'skip', account: a, date: x.date })}>Skip</button>}</span></li>))}</ul>
          {dues.length > 4 && <button class="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${dues.length} due dates`}</button>}
        </> : <><p>Set an amount and due date to track when {child.name} is late.</p><button class="btn" onClick={() => open({ form: 'account', childId: child.id, account: a })}>Set a schedule</button></>}
      </section>}
      <Skips a={a} />
      <section class="panel"><h2>History</h2>
        {rows.length ? <ul class="lines">{rows.map(({ entry, after }) => <EntryLine key={entry.id} e={entry} owes={a.kind !== 'savings'} after={after} onOpen={() => open({ form: 'entry', childId: child.id, entry })} />)}</ul> : <p>No entries yet.</p>}</section></>
  );
}

function Skips({ a }: { a: Account }) {
  const list = [...(a.skips ?? [])].sort((x, y) => (x.date < y.date ? 1 : -1));
  if (!list.length) return null;
  const undo = (id: string) => change((d) => { const x = d.accounts.find((y) => y.id === a.id)!; x.skips = x.skips!.filter((s) => s.id !== id); });
  return (
    <section class="panel"><h2>Skipped payments</h2>
      <p>{list.length} skipped, {money(list.reduce((n, s) => n + s.amount, 0))} in all.</p>
      <ul class="lines">{list.map((s) => (
        <li key={s.id}><span>{showDate(s.date)}<small>{[s.to && `Moved to ${showDate(s.to)}`, s.note].filter(Boolean).join('. ') || 'No reason given'}</small></span>
          <span class="amt"><b>{money(s.amount)}</b><button class="plain small" aria-label={`Undo skip for ${showDate(s.date)}`} onClick={() => undo(s.id)}>Undo</button></span></li>))}</ul>
    </section>
  );
}

function Bills({ d, a, open }: { d: BankData; a: Account; open: (o: Open) => void }) {
  const bills = a.bills ?? [], grace = a.graceDays ?? 0;
  const { items, credit } = owedItems(a, d.entries, today(), paysOf(d, a));
  const unpaid = items.filter((i) => i.left > 0);
  return (
    <>
      <section class="panel"><h2>Still to pay</h2>
        <ScheduleLine st={standing(a, d.entries, today(), paysOf(d, a))} />
        {unpaid.length ? <ul class="lines">{unpaid.map((i) => (
          <li key={`${i.entry.id}/${i.part}`}><button class="entry" onClick={() => open({ form: 'entry', childId: a.childId, entry: i.entry })}>
            <span>{entryTitle(i.entry)}<small>Due {showDay(i.due)}{i.of > 1 && `, part ${i.part} of ${i.of}`}{i.left < i.amount && `, ${money(i.amount - i.left)} paid`}</small></span>
            <span class="amt"><b>{money(i.left)}</b><small class={i.late ? 'late' : ''}>{i.late ? 'Late' : i.due <= today() ? 'Due now' : 'Coming up'}</small></span></button></li>))}</ul>
          : <p>{credit > 0 ? `Paid ahead by ${money(credit)}.` : 'Everything is paid.'}</p>}
      </section>
      <section class="panel"><h2>Every month</h2>
        {bills.length > 0 ? <ul class="lines">{bills.map((b) => (
          <li key={b.id}><button class="entry" onClick={() => open({ form: 'bill', account: a, bill: b })}>
            <span>{b.name}<small>Next due {showDate(b.next)}</small></span><span class="amt"><b>{money(b.amount)}</b></span></button></li>))}
          <li class="total"><span>Total each month</span><strong>{money(bills.reduce((n, b) => n + b.amount, 0))}</strong></li></ul>
          : <p>Add rent, phones, food or anything else they share. Each one is added to what they owe on its due date.</p>}
        {a.split && <p class="hint">{a.split === 1 ? 'Due in full on their next payday.' : `Split over the next ${a.split} paydays.`}</p>}
        <p class="hint">Late after {grace} {grace === 1 ? 'day' : 'days'}. Payments cover the oldest bill first.</p>
        <button class="btn" onClick={() => open({ form: 'bill', account: a })}>Add a monthly expense</button>
      </section></>
  );
}

function BankScreen({ d, open }: { d: BankData; open: (o: Open) => void }) {
  const h = holdings(d);
  const list = [...d.transfers].sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <><Top title="Bank" />
      <section class="panel"><h2>Where the kids' savings are</h2>
        <ul class="lines">
          <li><span>In your bank</span><strong>{money(h.inBank)}</strong></li>
          <li><span>Not in your bank yet<small>Cash, checks and apps</small></span><strong>{money(h.notInBank)}</strong></li>
          <li class="total"><span>Total you hold</span><strong>{money(h.held)}</strong></li></ul>
        {h.notInBank < 0 && <p class="field-error">Your transfers add up to more than the kids have saved. Check for a missing deposit or a transfer entered twice.</p>}
        {h.inBank < 0 && <p class="field-error">More has come out of the bank than went in. Add the transfer that put it there.</p>}
        <button class="btn primary" onClick={() => open({ form: 'transfer' })}>Add bank transfer</button></section>
      <section class="panel"><h2>Transfers</h2>
        {list.length ? <ul class="lines">{list.map((t) => (
          <li key={t.id}><button class="entry" onClick={() => open({ form: 'transfer', transfer: t })}>
            <span>{t.direction === 'toBank' ? 'Into bank' : 'Out of bank'}<small>{showDate(t.date)}, {sourceLabel(t.source)}, {t.money === 'savings' ? "kids' savings" : 'payments to you'}{t.note && `, ${t.note}`}</small></span>
            <span class="amt"><b>{money(t.amount)}</b></span></button></li>))}</ul> : <p>No transfers yet. A transfer never changes a child's balance, only where the money is.</p>}</section></>
  );
}

function RestoreButton() {
  const [found, setFound] = useState<BankData | null>(null);
  const [error, setError] = useState('');
  const pick = async (f?: File) => {
    if (!f) return;
    const r = readData(await f.text());
    setFound(r); setError(r ? '' : "That file isn't a Bank of Randy backup.");
  };
  if (found) return (
    <div class="confirm" role="alert"><p>This backup has {found.children.length} children and {found.entries.length} entries. Restoring replaces everything in the app now.</p>
      <div class="row"><button class="btn danger solid" onClick={() => { replaceAll(found); setFound(null); }}>Replace with backup</button><button class="btn" onClick={() => setFound(null)}>Cancel</button></div></div>);
  return <><label class="btn file">Restore a backup<input type="file" onChange={(e) => { void pick(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>{error && <p class="field-error" role="alert">{error}</p>}</>;
}

function More({ d, go }: { d: BankData; go: (r: Route) => void }) {
  const [name, setName] = useState(d.settings.bankName);
  const [info, setInfo] = useState('');
  return (
    <><Top title="More" />
      <section class="panel"><h2>Import</h2><p>Bring in history from Google Sheets. Rows you already have are skipped.</p><button class="btn" onClick={() => go({ at: 'import' })}>Import from Google Sheets</button></section>
      <section class="panel"><h2>Phone reminders</h2><p>Get a notice at 9 AM when money is due, and again when it's late.</p>
        <label class="check"><input type="checkbox" checked={d.settings.notify} onChange={async (e) => {
          const box = e.currentTarget, want = box.checked;
          if (want && !(await allowNotices())) { box.checked = false; setInfo(isNative ? 'Notifications are off for this app. Turn them on in Android settings.' : 'Phone reminders only work in the installed Android app.'); return; }
          setInfo(''); change((x) => { x.settings.notify = want; });
        }} /> Remind me</label>{info && <p class="hint" role="status">{info}</p>}</section>
      <section class="panel"><h2>Backup</h2><p>Everything is stored on this phone. Save a copy to Google Drive or email it to yourself now and then.</p>
        <button class="btn" onClick={() => shareFile(`bank-of-randy-backup-${today()}.json`, JSON.stringify(d)).catch(() => setInfo("The backup couldn't be shared."))}>Save a backup</button><RestoreButton /></section>
      <section class="panel"><h2>Bank name</h2><Field label="Shown in the app and in messages"><input value={name} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        <button class="btn" disabled={!name.trim() || name.trim() === d.settings.bankName} onClick={() => change((x) => { x.settings.bankName = name.trim(); })}>Save name</button></section></>
  );
}

function Broken() {
  return <main><Top title="Your records couldn't be opened" /><section class="panel"><p>The saved file on this phone can't be read. Nothing has been overwritten. Close the app and open it again. If that doesn't help, restore your latest backup.</p>
    <RestoreButton /><DangerButton label="Start empty" confirm="Start empty" detail="Start with an empty bank? Saving will replace the unreadable file." onConfirm={() => replaceAll(emptyData())} /></section></main>;
}
