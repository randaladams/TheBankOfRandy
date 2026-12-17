import Papa from 'papaparse';
import { addDays, parseDate } from './dates';
import { parseMoney } from './money';
import { signed } from './ledger';
import { newId, sourceLabel, type AccountKind, type BankData, type Child, type Entry, type EntryType, type SourceId } from './types';

export interface Table { named: boolean; headers: string[]; rows: { line: number; cells: string[] }[] }

export interface Mapping {
  date: number; child: number; amount: number; moneyIn: number; moneyOut: number;
  account: number; type: number; source: number; note: number; // column index, or -1
  fixedChild: string; // used when there is no child column
  defaultKind: AccountKind; // used when a row doesn't say
  plusOnLoan: 'payment' | 'lend'; // what a positive loan amount means when a row doesn't say
}

const HEADER_WORDS: Record<string, RegExp> = {
  date: /\b(date|day|when)\b/i,
  child: /\b(child|kid|name|who|person)\b/i,
  moneyIn: /\b(deposits?|deposited|in|credits?|paid in|payments?|received)\b/i,
  moneyOut: /\b(withdrawals?|withdrawn|withdraw|out|debits?|borrowed|lent)\b/i,
  amount: /\b(amount|amt|total paid|value)\b/i,
  account: /\b(account|acct|category)\b/i,
  type: /\b(type|transaction|action|kind)\b/i,
  source: /\b(source|method|how|via|from|form|app)\b/i,
  note: /\b(notes?|memo|description|desc|details?|comments?|reason)\b/i,
};
const FIELDS = ['date', 'amount', 'note', 'source', 'account', 'type', 'moneyOut', 'moneyIn', 'child'] as const;

export function parseTable(text: string): Table {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: false });
  const all = parsed.data
    .map((cells, i) => ({ line: i + 1, cells: cells.map((c) => c.trim()) }))
    .filter((r) => r.cells.some(Boolean));
  if (!all.length) return { named: false, headers: [], rows: [] };
  const score = (cells: string[]) =>
    cells.filter((c) => c && parseMoney(c) === null && !parseDate(c) && Object.values(HEADER_WORDS).some((w) => w.test(c))).length;
  let head = -1, best = 1;
  all.slice(0, 15).forEach((r, i) => { const n = score(r.cells); if (n > best) { best = n; head = i; } });
  const width = Math.max(...all.map((r) => r.cells.length));
  const headers = Array.from({ length: width }, (_, i) => (head >= 0 && all[head].cells[i]) || `Column ${letter(i)}`);
  return { named: head >= 0, headers, rows: all.slice(head + 1) };
}
const letter = (i: number): string => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

export function guessMapping(t: Table): Mapping {
  const m: Mapping = {
    date: -1, child: -1, amount: -1, moneyIn: -1, moneyOut: -1, account: -1, type: -1, source: -1, note: -1,
    fixedChild: '', defaultKind: 'savings', plusOnLoan: 'payment',
  };
  const used = new Set<number>();
  for (const f of FIELDS) {
    const i = t.headers.findIndex((h, n) => !used.has(n) && !/balance/i.test(h) && HEADER_WORDS[f].test(h));
    if (i >= 0) { m[f] = i; used.add(i); }
  }
  if (m.date < 0) m.date = t.headers.findIndex((_, i) => !used.has(i) && t.rows.slice(0, 10).some((r) => parseDate(r.cells[i] ?? '')));
  if (m.date >= 0) used.add(m.date);
  if (m.amount >= 0) { m.moneyIn = -1; m.moneyOut = -1; }
  const fill = (i: number, test: (c: string) => boolean) => t.rows.filter((r) => r.cells[i] && test(r.cells[i])).length;
  const best = (test: (c: string) => boolean) => {
    let at = -1, most = 0;
    t.headers.forEach((h, i) => { const n = used.has(i) || /balance|total/i.test(h) ? 0 : fill(i, test); if (n > most) { most = n; at = i; } });
    return most >= t.rows.length / 2 ? at : -1;
  };
  if (m.amount < 0 && m.moneyIn < 0 && m.moneyOut < 0) { m.amount = best((c) => parseMoney(c) !== null); if (m.amount >= 0) used.add(m.amount); }
  if (!t.named) {
    // One unnamed text column often holds both "Cash app" and reasons like "Books".
    const text = best((c) => parseMoney(c) === null && !parseDate(c));
    if (text >= 0) { if (t.rows.some((r) => readSource(r.cells[text] ?? '') !== 'unknown')) m.source = text; else m.note = text; }
  }
  return m;
}

function readKind(text: string): AccountKind | null {
  if (/loan|borrow|lent|lend|owe|debt/i.test(text)) return 'loan';
  if (/saving|bank|deposit|withdr/i.test(text)) return 'savings';
  return null;
}
function readType(text: string, kind: AccountKind): EntryType | null {
  if (!text) return null;
  if (/opening|starting|beginning|brought forward|carried/i.test(text)) return 'opening';
  if (/interest|fee\b|late charge/i.test(text)) return kind === 'loan' ? 'charge' : 'interest';
  if (kind === 'loan') {
    if (/pay|paid|repa|deposit|credit/i.test(text)) return 'payment';
    if (/lent|lend|borrow|advance|new loan|^loan$|withdr/i.test(text)) return 'lend';
    return null;
  }
  if (/withdr|took|taken|spent|cash ?out|debit/i.test(text)) return 'withdrawal';
  if (/deposit|saved|saving|credit|added/i.test(text)) return 'deposit';
  return null;
}
const SOURCE_WORDS: [SourceId, RegExp][] = [
  ['cashapp', /cash ?app/i], ['venmo', /venmo/i], ['zelle', /zelle/i], ['paypal', /paypal/i],
  ['check', /\b(check|cheque|ck)\b/i], ['bank', /\bbank\b|\bach\b|direct dep/i], ['cash', /\bcash\b(?! ?app)/i],
];
/** Only answers when the text names exactly one source, so "Bank + cash" stays unrecorded. */
export function readSource(text: string): SourceId {
  const hits = SOURCE_WORDS.filter(([, w]) => w.test(text));
  return hits.length === 1 ? hits[0][0] : 'unknown';
}
const OPENING = /\b(opening|starting|beginning) balance\b|\bbalance (brought |carried )?forward\b|\b(brought|carried) forward\b/i;

export interface PlannedRow {
  line: number; child: string; kind: AccountKind; type: EntryType; amount: number; date: string;
  source: SourceId; note: string; duplicate: boolean;
}
export interface Problem { line: number; reason: string; text: string }
export interface ImportPlan {
  rows: PlannedRow[]; problems: Problem[];
  assumedStart: string | null; // date given to a starting balance that had none
  sheetTotal: number | null; // a "Total" the sheet itself shows, to check against
  totals: { child: string; kind: AccountKind; count: number; before: number; after: number }[];
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const findChild = (d: BankData, name: string) => d.children.find((c) => sameName(c.name, name));
const findAccount = (d: BankData, child: Child | undefined, kind: AccountKind) =>
  child && d.accounts.find((a) => a.childId === child.id && a.kind === kind);

export function planImport(t: Table, m: Mapping, d: BankData): ImportPlan {
  const rows: PlannedRow[] = [], problems: Problem[] = [];
  const cell = (r: { cells: string[] }, i: number) => (i >= 0 ? (r.cells[i] ?? '') : '');

  const dates = t.rows.map((r) => parseDate(cell(r, m.date))).filter((x): x is string => !!x).sort();
  let assumedStart: string | null = null, sheetTotal: number | null = null;

  for (const r of t.rows) {
    const label = r.cells.findIndex((c) => /^(grand )?total:?$/i.test(c));
    if (label >= 0) sheetTotal = parseMoney(r.cells[label - 1] ?? '') ?? parseMoney(r.cells[label + 1] ?? '') ?? sheetTotal;
    const bad = (reason: string) => problems.push({ line: r.line, reason, text: r.cells.filter(Boolean).join(' | ') });
    const dateText = cell(r, m.date);
    const opening = r.cells.some((c) => OPENING.test(c));
    let date = parseDate(dateText);
    if (!date && opening && dates.length) date = assumedStart = addDays(dates[0], -1);
    if (!date) { bad(dateText ? `Can't read the date "${dateText}"` : 'No date'); continue; }
    const child = (m.child >= 0 ? cell(r, m.child) : m.fixedChild).trim();
    if (!child) { bad('No child name'); continue; }
    const typeText = cell(r, m.type), accountText = cell(r, m.account);
    const kind = readKind(accountText) ?? readKind(typeText) ?? m.defaultKind;
    const stated = opening ? 'opening' : readType(typeText, kind) ?? readType(accountText.replace(/^(savings?|loans?)$/i, ''), kind);
    const sourceText = cell(r, m.source);
    const source = readSource(sourceText);
    // Keep anything the source column says beyond the plain name, like "check 12".
    const extra = sourceLabel(source).toLowerCase().replace(/ /g, '') === sourceText.toLowerCase().replace(/ /g, '') ? '' : sourceText;
    const note = [cell(r, m.note), extra].filter(Boolean).join(', ');
    const add = (type: EntryType, amount: number) =>
      rows.push({ line: r.line, child, kind, type, amount, date, source, note, duplicate: false });

    if (m.amount >= 0) {
      const text = cell(r, m.amount);
      const cents = parseMoney(text);
      if (cents === null) { bad(text ? `Can't read the amount "${text}"` : 'No amount'); continue; }
      if (cents === 0) { bad('Amount is zero'); continue; }
      if (typeText && !stated && cents > 0) { bad(`Don't know what "${typeText}" means`); continue; }
      const plus: EntryType = kind === 'savings' ? 'deposit' : m.plusOnLoan;
      const minus: EntryType = kind === 'savings' ? 'withdrawal' : m.plusOnLoan === 'payment' ? 'lend' : 'payment';
      const type = stated ?? (cents > 0 ? plus : minus);
      // A negative number only makes sense for money going out, or a loan movement.
      if (cents < 0 && (type === 'deposit' || type === 'interest' || type === 'opening' || type === 'charge')) {
        bad(`A ${type} can't be negative`); continue;
      }
      add(type, Math.abs(cents));
    } else {
      let found = false, unreadable = '';
      for (const [col, type] of [
        [m.moneyIn, kind === 'savings' ? 'deposit' : 'payment'],
        [m.moneyOut, kind === 'savings' ? 'withdrawal' : 'lend'],
      ] as [number, EntryType][]) {
        const text = cell(r, col);
        if (!text || text === '-') continue;
        const cents = parseMoney(text);
        if (cents === null) unreadable = text;
        else if (cents !== 0) {
          found = true;
          const isIn = type === 'deposit' || type === 'payment';
          add(isIn && cents > 0 && (stated === 'opening' || stated === 'interest') ? stated
            : isIn && cents < 0 ? (kind === 'savings' ? 'withdrawal' : 'lend') : type, Math.abs(cents));
        }
      }
      if (unreadable) bad(`Can't read the amount "${unreadable}"`);
      else if (!found) bad('No amount');
    }
  }

  // Skip what is already recorded. Two identical rows on one day can be real, so
  // only as many are skipped as already exist.
  const key = (account: string, e: { date: string; type: string; amount: number }) => `${account}|${e.date}|${e.type}|${e.amount}`;
  const have = new Map<string, number>();
  for (const e of d.entries) { const k = key(e.accountId, e); have.set(k, (have.get(k) ?? 0) + 1); }
  for (const r of rows) {
    const acct = findAccount(d, findChild(d, r.child), r.kind);
    const k = acct && key(acct.id, r);
    const n = k ? (have.get(k) ?? 0) : 0;
    if (k && n > 0) { r.duplicate = true; have.set(k, n - 1); }
  }

  const totals = new Map<string, ImportPlan['totals'][number]>();
  for (const r of rows) {
    const k = `${r.child.toLowerCase()}|${r.kind}`;
    let x = totals.get(k);
    if (!x) {
      const acct = findAccount(d, findChild(d, r.child), r.kind);
      const before = acct ? d.entries.reduce((n, e) => (e.accountId === acct.id ? n + signed(e) : n), 0) : 0;
      totals.set(k, (x = { child: findChild(d, r.child)?.name ?? r.child, kind: r.kind, count: 0, before, after: before }));
    }
    if (!r.duplicate) { x.count++; x.after += signed(r); }
  }
  return { rows, problems, assumedStart, sheetTotal, totals: [...totals.values()] };
}

/** Adds the new rows, creating children and accounts as needed. Returns the batch id so it can be undone. */
export function applyImport(d: BankData, plan: ImportPlan): string {
  const batchId = newId();
  for (const r of plan.rows) {
    if (r.duplicate) continue;
    let child = findChild(d, r.child);
    if (!child) d.children.push((child = { id: newId(), name: r.child, phone: '', color: d.children.length % 6 }));
    let acct = findAccount(d, child, r.kind);
    if (!acct) d.accounts.push((acct = { id: newId(), childId: child.id, kind: r.kind, name: r.kind === 'loan' ? 'Loan' : 'Savings', schedule: null }));
    const e: Entry = { id: newId(), accountId: acct.id, type: r.type, amount: r.amount, date: r.date, source: r.source, note: r.note, batchId };
    d.entries.push(e);
  }
  return batchId;
}
