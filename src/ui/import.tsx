import { useMemo, useState } from 'preact/hooks';
import { showDate } from '../lib/dates';
import { applyImport, guessMapping, parseTable, planImport, type Mapping, type Table } from '../lib/importer';
import { signed } from '../lib/ledger';
import { money } from '../lib/money';
import { change, data } from '../lib/store';
import { sourceLabel, TYPE_LABEL } from '../lib/types';
import { Choice, DangerButton, Field } from './kit';

export function ImportScreen({ onDone }: { onDone: () => void }) {
  const [table, setTable] = useState<Table | null>(null);
  const [map, setMap] = useState<Mapping | null>(null);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ batch: string; count: number } | null>(null);
  const plan = useMemo(() => (table && map ? planImport(table, map, data) : null), [table, map, done]);

  const read = (text: string) => {
    const t = parseTable(text);
    if (!t.rows.length || t.headers.length < 2) { setError('No rows found. Copy the cells from your sheet, including the headings, or choose a CSV file.'); return; }
    setError(''); setTable(t); setMap(guessMapping(t));
  };
  const pick = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    if (text.startsWith('PK') || text.includes('\0')) { setError('That looks like an Excel file. In Google Sheets, export it as "Comma-separated values (.csv)" and choose that.'); return; }
    read(text);
  };

  if (done) return (
    <section class="panel"><h2>{done.count} {done.count === 1 ? 'entry' : 'entries'} imported</h2>
      <p>Check each balance against your sheet. If something is off, undo and try again.</p>
      <button class="btn primary" onClick={onDone}>See balances</button>
      <DangerButton label="Undo this import" confirm="Undo import" detail={`Remove the ${done.count} entries this import added?`}
        onConfirm={() => { change((d) => {
          d.entries = d.entries.filter((e) => e.batchId !== done.batch);
        }); setDone(null); }} />
    </section>
  );
  if (!table || !map || !plan) return (
    <section class="panel">
      <p>Open your Google Sheet, select the rows with their headings, and copy them. Then paste here.</p>
      <Field label="Paste from your sheet"><textarea rows={6} value={paste} onInput={(e) => setPaste(e.currentTarget.value)} /></Field>
      <button class="btn primary" disabled={!paste.trim()} onClick={() => read(paste)}>Read pasted rows</button>
      <label class="btn file">Choose a CSV file<input type="file" onChange={(e) => { void pick(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>
      {error && <p class="field-error" role="alert">{error}</p>}
      <p class="hint">You'll see every row before anything is saved.</p>
    </section>
  );

  const set = (p: Partial<Mapping>) => setMap({ ...map, ...p });
  const col = (key: 'date' | 'child' | 'amount' | 'moneyIn' | 'moneyOut' | 'account' | 'type' | 'source' | 'note', label: string, none: string) => (
    <Field label={label}><select value={map[key]} onChange={(e) => set({ [key]: Number(e.currentTarget.value) })}>
      <option value={-1}>{none}</option>{table.headers.map((h, i) => <option value={i} key={i}>{h}</option>)}</select></Field>
  );
  const split = map.amount < 0;
  const fresh = plan.rows.filter((r) => !r.duplicate), dup = plan.rows.length - fresh.length;
  return (
    <>
      <section class="panel"><h2>Match your columns</h2>
        <div class="grid2">
          {col('date', 'Date', 'Choose a column')}
          {col('child', 'Child', 'No column')}
          {map.child < 0 && <Field label="Whose rows are these?"><input value={map.fixedChild} list="kids" onInput={(e) => set({ fixedChild: e.currentTarget.value })} /><datalist id="kids">{data.children.map((c) => <option value={c.name} key={c.id} />)}</datalist></Field>}
          {col('amount', 'Amount', 'Separate in and out')}
          {split && col('moneyIn', 'Deposits or payments', 'No column')}
          {split && col('moneyOut', 'Withdrawals or money lent', 'No column')}
          {col('type', 'What happened', 'No column')}
          {col('account', 'Savings or loan', 'No column')}
          {col('source', 'Where it came from, or reason', 'No column')}
          {col('note', 'Note', 'No column')}
        </div>
        <Choice label="If a row doesn't say, it is" value={map.defaultKind} options={[{ id: 'savings', label: 'Savings' }, { id: 'loan', label: 'A loan' }]} onPick={(v) => set({ defaultKind: v })} />
        {!split && <Choice label="A plain loan amount means" value={map.plusOnLoan} options={[{ id: 'payment', label: 'They paid you' }, { id: 'lend', label: 'You lent it' }]} onPick={(v) => set({ plusOnLoan: v })} />}
      </section>
      {map.child < 0 && !map.fixedChild.trim() ? <section class="panel"><p>Enter the child's name above to see the result.</p>
        <button class="btn" onClick={() => { setTable(null); setMap(null); }}>Start over</button></section>
      : <section class="panel"><h2>Check the result</h2>
        {plan.totals.length > 0 && <ul class="lines">{plan.totals.map((t) => (
          <li key={t.child + t.kind}><span>{t.child}, {t.kind}<small>{t.count} new</small></span><strong>{money(t.after)}</strong></li>))}</ul>}
        {plan.sheetTotal !== null && plan.totals.length === 1 && (plan.totals[0].after === plan.sheetTotal
          ? <p class="match">Matches the total on your sheet.</p>
          : <p class="field-error">Your sheet's total is {money(plan.sheetTotal)}, which is {money(Math.abs(plan.totals[0].after - plan.sheetTotal))} different. Check the rows before importing.</p>)}
        {plan.assumedStart && <p class="hint">Your starting balance has no date, so it will be dated {showDate(plan.assumedStart)}, the day before your first entry.</p>}
        <p>{fresh.length} to import{dup ? `, ${dup} already recorded` : ''}{plan.problems.length ? `, ${plan.problems.length} left out` : ''}.</p>
        {plan.problems.length > 0 && <details open={plan.problems.length <= 5}><summary>Rows left out</summary><ul class="lines">{plan.problems.slice(0, 200).map((p, i) => <li key={i}><span>Row {p.line}: {p.reason}<small>{p.text}</small></span></li>)}</ul></details>}
        {fresh.length > 0 && <details><summary>Rows to import</summary><ul class="lines">{fresh.slice(0, 300).map((r, i) => (
          <li key={i}><span>{r.child}: {TYPE_LABEL[r.type]}<small>{showDate(r.date)}{r.source !== 'unknown' && `, ${sourceLabel(r.source)}`}{r.note && `, ${r.note}`}</small></span><strong>{money(signed(r))}</strong></li>))}</ul>
          {fresh.length > 300 && <p class="hint">Showing the first 300.</p>}</details>}
        <button class="btn primary" disabled={!fresh.length} onClick={() => { let batch = ''; change((d) => { batch = applyImport(d, plan); }); setDone({ batch, count: fresh.length }); }}>Import {fresh.length} {fresh.length === 1 ? 'entry' : 'entries'}</button>
        <button class="btn" onClick={() => { setTable(null); setMap(null); }}>Start over</button>
      </section>}
    </>
  );
}
