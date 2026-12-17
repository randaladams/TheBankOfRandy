import { showDate } from './dates';
import { accountsOf, balance, byDate, signed } from './ledger';
import { money } from './money';
import { owedItems, standing } from './bills';
import { entryTitle, sourceLabel, type BankData, type Child } from './types';

/** WhatsApp wants digits with a country code. Ten digits are treated as a US number. */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  return digits.length === 10 ? `1${digits}` : digits.length >= 11 ? digits : '';
}
export const whatsappLink = (phone: string, text: string) =>
  `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`;

const plain = (kind: string, name: string) => (kind === 'loan' && !/loan/i.test(name) ? `${name} loan` : name);

export function balanceMessage(d: BankData, c: Child, today: string): string {
  const lines = accountsOf(d, c.id).map((a) => {
    const b = balance(d, a.id);
    if (a.kind === 'house') return `${a.name}: ${b > 0 ? `${money(b)} left to pay` : b < 0 ? `paid ahead by ${money(-b)}` : 'all paid'}`;
    return a.kind === 'savings' ? `${plain(a.kind, a.name)}: ${money(b)}` : `${plain(a.kind, a.name)}: ${b > 0 ? `${money(b)} left to pay` : 'paid off'}`;
  });
  return [`Hi ${c.name}, here are your balances at ${d.settings.bankName} as of ${showDate(today)}:`, '', ...lines].join('\n');
}

export function reminderMessage(d: BankData, c: Child, today: string): string | null {
  const lines: string[] = [];
  for (const a of accountsOf(d, c.id)) {
    const st = standing(a, d.entries, today, c.pays);
    if (!st) continue;
    if (a.kind === 'house') {
      if (st.behind > 0) {
        const late = owedItems(a, d.entries, today, c.pays).items.filter((i) => i.late);
        lines.push(`Your share of house expenses is late. ${money(st.behind)} has been due since ${showDate(st.lateSince!)}:`);
        for (const i of late) lines.push(`- ${entryTitle(i.entry)}, due ${showDate(i.due, false)}: ${money(i.left)}`);
      }
      if (st.next) lines.push(`Your ${st.behind > 0 ? 'next ' : ''}house expenses of ${money(st.next.amount)} are due ${showDate(st.next.date)}.`);
      continue;
    }
    const what = a.kind === 'loan' ? `${a.name === 'Loan' ? 'loan' : plain(a.kind, a.name)} payment` : 'savings deposit';
    if (st.behind > 0) lines.push(`Your ${what} is late. ${money(st.behind)} has been due since ${showDate(st.lateSince!)}.`);
    if (st.next) lines.push(`Your ${st.behind > 0 ? 'next ' : ''}${what} of ${money(st.next.amount)} is due ${showDate(st.next.date)}.`);
  }
  if (!lines.length) return null;
  return [`Hi ${c.name}, a reminder from ${d.settings.bankName}.`, '', ...lines].join('\n');
}

export function statementMessage(d: BankData, c: Child, month: string): string {
  const out = [`${d.settings.bankName}: ${c.name}'s statement for ${showDate(`${month}-01`).replace(' 1,', '')}`];
  for (const a of accountsOf(d, c.id)) {
    const all = d.entries.filter((e) => e.accountId === a.id).sort(byDate);
    const start = all.filter((e) => e.date < `${month}-01`).reduce((n, e) => n + signed(e), 0);
    const rows = all.filter((e) => e.date.startsWith(month));
    out.push('', `${plain(a.kind, a.name)}${a.kind !== 'savings' ? ' (amount owed)' : ''}`, `Start: ${money(start)}`);
    for (const e of rows) {
      const src = e.source === 'unknown' ? '' : `, ${sourceLabel(e.source)}`;
      out.push(`${showDate(e.date, false)}: ${entryTitle(e)} ${signed(e) > 0 ? '+' : ''}${money(signed(e))}${src}`);
    }
    if (!rows.length) out.push('No activity');
    for (const s of (a.skips ?? []).filter((x) => x.date.startsWith(month))) {
      out.push(`${showDate(s.date, false)}: Skipped ${money(s.amount)}${s.to ? `, now due ${showDate(s.to, false)}` : ''}${s.note ? ` (${s.note})` : ''}`);
    }
    out.push(`End: ${money(start + rows.reduce((n, e) => n + signed(e), 0))}`);
  }
  return out.join('\n');
}
