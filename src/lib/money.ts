/** "$1,234.50", "(20)", "-20", "20-" → signed cents. Anything unclear → null, never a guess. */
export function parseMoney(text: string): number | null {
  let s = text.trim().replace(/[\u2212\u2013]/g, '-').replace(/\s/g, '');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  const m = /^([+-]?)(?:US)?\$?([+-]?)(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2})0*)?$/.exec(s);
  if (!m || (!m[3] && !m[4]) || (m[1] && m[2])) return null;
  if ((m[1] || m[2]) === '-') neg = !neg;
  const cents = Number((m[3] || '0').replace(/,/g, '')) * 100 + Number((m[4] ?? '').padEnd(2, '0'));
  return neg && cents ? -cents : cents;
}

export function money(cents: number): string {
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  return `${cents < 0 ? '-' : ''}$${whole}.${String(abs % 100).padStart(2, '0')}`;
}
export const moneyInput = (cents: number) => (cents / 100).toFixed(2);
