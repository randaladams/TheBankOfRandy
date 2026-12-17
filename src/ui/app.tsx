import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { readData } from '../lib/backup';
import { FREQ_LABEL, showDate, today } from '../lib/dates';
import { accountsOf, balance, childTotals, entriesOf, holdings, loanProgress, signed, withRunning } from '../lib/ledger';
import { money } from '../lib/money';
import { allowNotices, isNative, onBackAndResume, shareFile } from '../lib/native';
import { evaluate, type DueStatus, type ScheduleState } from '../lib/schedule';
import { change, nudge, replaceAll, saveError, status, useBank } from '../lib/store';
import { emptyData, sourceLabel, TYPE_LABEL, type Account, type BankData, type Child, type Entry, type Transfer } from '../lib/types';
import { AccountForm, ChildForm, EntryForm, MessageForm, TransferForm } from './forms';
import { ImportScreen } from './import';
import { DangerButton, Field } from './kit';

type Route = { at: 'kids' | 'bank' | 'more' | 'import' } | { at: 'child' | 'account'; id: string };
type Open =
  | { form: 'entry'; childId: string; accountId?: string; entry?: Entry }
  | { form: 'child'; child?: Child } | { form: 'account'; childId: string; account?: Account }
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
  return accountsOf(d, childId).reduce((n, a) => n + (evaluate(a, d.entries, today())?.behind ?? 0), 0);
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
              {!accts.length && <span><small>No accounts yet</small></span>}
            </span>
            {late > 0 && <span class="stamp">Late {money(late)}</span>}
          </button></li>);
      })}</ul>
      <button class="btn" onClick={() => open({ form: 'child' })}>Add a child</button></>
  );
}

function ScheduleLine({ a, st }: { a: Account; st: ScheduleState | null }) {
  if (!a.schedule || !st) return null;
  return (
    <p class="sched">
      {st.behind > 0 && <strong class="late">{money(st.behind)} late since {showDate(st.lateSince!, false)}. </strong>}
      {st.next ? `${st.next.paid ? 'Remaining ' : ''}${money(st.next.amount - st.next.paid)} due ${showDate(st.next.date, false)}.` : st.behind ? '' : 'Nothing due.'}
    </p>
  );
}

function ChildScreen({ d, child, go, back, open }: { d: BankData; child: Child; go: (r: Route) => void; back: () => void; open: (o: Open) => void }) {
  const accts = accountsOf(d, child.id);
  return (
    <><header class={`cover cover-${child.color}`}><Rosette />
        <div class="cover-bar"><button class="plain" onClick={back}>Back</button><button class="plain" onClick={() => open({ form: 'child', child })}>Edit</button></div>
        <h1>{child.name}</h1></header>
      <div class="row actions">
        {accts.length > 0 && <button class="btn primary" onClick={() => open({ form: 'entry', childId: child.id })}>Add entry</button>}
        {accts.length > 0 && <button class="btn" onClick={() => open({ form: 'message', child, first: behindOf(d, child.id) > 0 ? 'reminder' : undefined })}>WhatsApp</button>}
      </div>
      {accts.map((a) => {
        const st = evaluate(a, d.entries, today()), p = a.kind === 'loan' ? loanProgress(d, a) : null, recent = entriesOf(d, a.id).reverse().slice(0, 3);
        return (
          <section class="panel" key={a.id}>
            <button class="acct" onClick={() => go({ at: 'account', id: a.id })}>
              <span>{a.name}<small>{a.kind === 'loan' ? 'Owes you' : 'You hold'}</small></span><strong class="figure">{money(balance(d, a.id))}</strong></button>
            {p && p.lent > 0 && <><progress max={p.lent} value={Math.min(p.paid, p.lent)} aria-label="Loan paid" /><p class="hint">{money(p.paid)} paid of {money(p.lent)}</p></>}
            <ScheduleLine a={a} st={st} />
            <ul class="lines">{recent.map((e) => <EntryLine key={e.id} e={e} onLoan={a.kind === 'loan'} onOpen={() => open({ form: 'entry', childId: child.id, entry: e })} />)}</ul>
            <button class="plain" onClick={() => go({ at: 'account', id: a.id })}>{recent.length ? `See all ${a.name.toLowerCase()} history` : 'Open account'}</button>
          </section>);
      })}
      <button class="btn" onClick={() => open({ form: 'account', childId: child.id })}>Add an account</button></>
  );
}

function EntryLine({ e, after, onLoan, onOpen }: { e: Entry; after?: number; onLoan: boolean; onOpen: () => void }) {
  const v = signed(e);
  return (
    <li><button class="entry" onClick={onOpen}>
      <span>{TYPE_LABEL[e.type]}<small>{showDate(e.date)}{e.source !== 'unknown' && `, ${sourceLabel(e.source)}`}{e.note && `, ${e.note}`}</small></span>
      <span class="amt"><b class={e.type === 'payment' || (v > 0 && e.type !== 'lend' && e.type !== 'charge' && !onLoan) ? 'plus' : 'minus'}>{v > 0 ? '+' : ''}{money(v)}</b>{after !== undefined && <small>{money(after)}</small>}</span>
    </button></li>
  );
}

const DUE_LABEL: Record<DueStatus, string> = { onTime: 'On time', paidLate: 'Paid late', partial: 'Partly paid', missed: 'Late', due: 'Due now', upcoming: 'Coming up', skipped: 'Excused' };

function AccountScreen({ d, account: a, back, open }: { d: BankData; account: Account; back: () => void; open: (o: Open) => void }) {
  const child = d.children.find((c) => c.id === a.childId)!;
  const st = evaluate(a, d.entries, today());
  const rows = withRunning(entriesOf(d, a.id)).reverse();
  const [all, setAll] = useState(false);
  const dues = st ? [...st.dues].reverse() : [];
  const excuse = (date: string) => change((x) => {
    const s = x.accounts.find((y) => y.id === a.id)!.schedule!;
    s.skipped = s.skipped.includes(date) ? s.skipped.filter((y) => y !== date) : [...s.skipped, date];
  });
  return (
    <><header class={`cover cover-${child.color}`}><Rosette />
        <div class="cover-bar"><button class="plain" onClick={back}>Back</button><button class="plain" onClick={() => open({ form: 'account', childId: child.id, account: a })}>Edit</button></div>
        <h1>{child.name}'s {a.name.toLowerCase()}</h1><p class="cover-figure">{money(balance(d, a.id))}</p></header>
      <div class="row actions"><button class="btn primary" onClick={() => open({ form: 'entry', childId: child.id, accountId: a.id })}>Add entry</button></div>
      <section class="panel"><h2>Regular {a.kind === 'loan' ? 'payments' : 'deposits'}</h2>
        {a.schedule && st ? <>
          <p>{money(a.schedule.amount)}, {FREQ_LABEL[a.schedule.freq].toLowerCase()}. Late after {a.schedule.graceDays} {a.schedule.graceDays === 1 ? 'day' : 'days'}.</p>
          <ScheduleLine a={a} st={st} />
          <ul class="lines">{dues.slice(0, all ? undefined : 4).map((x) => (
            <li key={x.date}><span>{showDate(x.date)}<small>{money(x.paid)} of {money(x.amount)}</small></span>
              <span class="amt"><b class={`due ${x.status}`}>{DUE_LABEL[x.status]}</b>
                {(x.status === 'missed' || x.status === 'partial' || x.status === 'skipped') && <button class="plain small" onClick={() => excuse(x.date)}>{x.status === 'skipped' ? 'Undo excuse' : 'Excuse'}</button>}</span></li>))}</ul>
          {dues.length > 4 && <button class="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${dues.length} due dates`}</button>}
        </> : <><p>Set an amount and due date to track when {child.name} is late.</p><button class="btn" onClick={() => open({ form: 'account', childId: child.id, account: a })}>Set a schedule</button></>}
      </section>
      <section class="panel"><h2>History</h2>
        {rows.length ? <ul class="lines">{rows.map(({ entry, after }) => <EntryLine key={entry.id} e={entry} onLoan={a.kind === 'loan'} after={after} onOpen={() => open({ form: 'entry', childId: child.id, entry })} />)}</ul> : <p>No entries yet.</p>}</section></>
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
            <span>{t.direction === 'toBank' ? 'Into bank' : 'Out of bank'}<small>{showDate(t.date)}, {sourceLabel(t.source)}, {t.money === 'savings' ? "kids' savings" : 'loan payments'}{t.note && `, ${t.note}`}</small></span>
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
