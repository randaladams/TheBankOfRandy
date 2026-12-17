import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { parseMoney } from '../lib/money';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header class="sheet-head"><h2>{title}</h2><button type="button" class="plain" onClick={onClose}>Close</button></header>
      {children}
    </dialog>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ComponentChildren }) {
  return (
    <label class="field"><span class="field-label">{label}</span>{children}
      {error ? <span class="field-error" role="alert">{error}</span> : hint ? <span class="hint">{hint}</span> : null}
    </label>
  );
}

export function MoneyField({ label, value, onInput, error, hint }: { label: string; value: string; onInput: (v: string) => void; error?: string; hint?: string }) {
  return (
    <Field label={label} error={error} hint={hint}>
      <span class="money-input"><span aria-hidden="true">$</span>
        <input inputMode="decimal" autocomplete="off" value={value} placeholder="0.00" onInput={(e) => onInput(e.currentTarget.value)} /></span>
    </Field>
  );
}
/** A positive amount in cents, or null. */
export const readAmount = (s: string) => { const c = parseMoney(s); return c !== null && c > 0 ? c : null; };

export function Choice<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; label: string }[]; value: T | ''; onPick: (v: T) => void }) {
  return (
    <fieldset class="choice"><legend class="field-label">{label}</legend>
      <div class="chips">{options.map((o) => (
        <button type="button" key={o.id} class="chip" aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{o.label}</button>
      ))}</div>
    </fieldset>
  );
}

/** First tap asks, second tap does it. */
export function DangerButton({ label, confirm, detail, onConfirm }: { label: string; confirm: string; detail: string; onConfirm: () => void }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" class="btn danger" onClick={() => setAsk(true)}>{label}</button>;
  return (
    <div class="confirm" role="alert"><p>{detail}</p>
      <div class="row"><button type="button" class="btn danger solid" onClick={onConfirm}>{confirm}</button>
        <button type="button" class="btn" onClick={() => setAsk(false)}>Keep it</button></div>
    </div>
  );
}
