import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { today } from './dates';
import { money } from './money';
import { whatsappLink } from './messages';
import { planNotices } from './schedule';
import type { BankData } from './types';

export const isNative = Capacitor.isNativePlatform();
const isDemo = import.meta.env.MODE === 'demo';
const DIR = 'bank', name = (slot: number) => `${DIR}/ledger-${slot}.json`;

export async function readSlots(): Promise<string[]> {
  if (!isNative) return [0, 1].map((s) => localStorage.getItem(name(s))).filter((x): x is string => x !== null);
  await Filesystem.mkdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {}); // already there
  const { files } = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
  const out: string[] = [];
  for (const s of [0, 1]) {
    if (!files.some((f) => f.name === `ledger-${s}.json`)) continue;
    const r = await Filesystem.readFile({ path: name(s), directory: Directory.Data, encoding: Encoding.UTF8 });
    out.push(r.data as string);
  }
  return out;
}
export async function writeSlot(slot: number, text: string) {
  if (isDemo) return;
  if (!isNative) return localStorage.setItem(name(slot), text);
  await Filesystem.writeFile({ path: name(slot), directory: Directory.Data, encoding: Encoding.UTF8, data: text, recursive: true });
}

export async function openWhatsApp(phone: string, text: string) {
  const url = whatsappLink(phone, text);
  if (isNative) await AppLauncher.openUrl({ url });
  else window.open(url, '_blank', 'noopener');
}
export async function shareText(text: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (isNative || typeof navigator.share === 'function') { await Share.share({ text }); return 'shared'; }
    await navigator.clipboard.writeText(text); return 'copied';
  } catch (e) { return /cancel|abort/i.test(String(e)) ? 'shared' : 'failed'; }
}
/** Hands the backup to Android's share screen, so it can go to Drive, email and so on. */
export async function shareFile(filename: string, text: string) {
  if (isNative) {
    const { uri } = await Filesystem.writeFile({ path: filename, directory: Directory.Cache, encoding: Encoding.UTF8, data: text });
    await Share.share({ title: filename, files: [uri] }).catch((e) => { if (!/cancel/i.test(String(e))) throw e; });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename; a.click();
}

export async function allowNotices(): Promise<boolean> {
  if (!isNative) return false;
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}
let pendingRefresh: Promise<void> = Promise.resolve();
export function refreshNotices(d: BankData): Promise<void> {
  if (!isNative) return Promise.resolve();
  return (pendingRefresh = pendingRefresh.then(async () => {
    const old = await LocalNotifications.getPending();
    if (old.notifications.length) await LocalNotifications.cancel({ notifications: old.notifications.map(({ id }) => ({ id })) });
    if (!d.settings.notify) return;
    const who = new Map(d.children.map((c) => [c.id, c.name]));
    const notifications = planNotices(d.accounts, d.entries, (a) => who.get(a.childId) ?? '', today(), money)
      .map((n) => ({ id: n.id, title: n.title, body: n.body, schedule: { at: new Date(`${n.date}T09:00:00`) } }))
      .filter((n) => n.schedule.at.getTime() > Date.now());
    if (notifications.length) await LocalNotifications.schedule({ notifications });
  }).catch((e) => console.error('Notifications:', e)));
}

export function onBackAndResume(back: () => boolean, resume: () => void) {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  if (!isNative) return;
  void App.addListener('backButton', () => { if (!back()) void App.exitApp(); });
}
