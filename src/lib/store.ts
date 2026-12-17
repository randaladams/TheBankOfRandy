import { useEffect, useState } from 'preact/hooks';
import { readData } from './backup';
import { refreshNotices, readSlots, writeSlot } from './native';
import { emptyData, type BankData } from './types';

export let data: BankData = emptyData();
export let status: 'loading' | 'ready' | 'broken' = 'loading';
export let saveError = '';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export async function load(demo?: BankData) {
  if (demo) { data = demo; status = 'ready'; emit(); return; }
  try {
    const slots = await readSlots();
    const good = slots.map(readData).filter((x): x is BankData => !!x).sort((a, b) => b.rev - a.rev);
    if (good.length) data = good[0];
    // Something is saved but can't be read: stop, rather than overwrite it with an empty bank.
    else if (slots.length) { status = 'broken'; emit(); return; }
    status = 'ready';
  } catch (e) { console.error(e); status = 'broken'; }
  emit();
  if (status === 'ready') void refreshNotices(data);
}

let queue: Promise<void> = Promise.resolve();
/** Saves alternate between two files, so a crash mid-save still leaves the previous good copy. */
function save() {
  const text = JSON.stringify(data), slot = data.rev % 2;
  queue = queue.then(() => writeSlot(slot, text)).then(
    () => { if (saveError) { saveError = ''; emit(); } },
    (e) => { console.error(e); saveError = 'Your last change could not be saved on this phone. Free up some space, then try again.'; emit(); },
  );
  void refreshNotices(data);
}
export function change(fn: (d: BankData) => void) {
  const next: BankData = structuredClone(data);
  fn(next);
  next.rev = data.rev + 1;
  data = next;
  save(); emit();
}
export const replaceAll = (d: BankData) => {
  const rev = data.rev;
  data = { ...d, rev: rev + 1 };
  status = 'ready';
  save(); emit();
};

export function useBank(): BankData {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); f(); /* data may have loaded before this ran */ return () => { listeners.delete(f); }; }, []);
  return data;
}
export const nudge = emit;
