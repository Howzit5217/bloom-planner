import { PREFIX } from '@/storage/db.web';
import type { LogItems } from './moveCode';

/**
 * Bloom Planner's web app moves from GitHub Pages to howzitstudio.com, which shows the same build at
 * the same path. Only the web code imports this file.
 */
const OLD_HOST = 'howzit5217.github.io';
const NEW_HOST = 'howzitstudio.com';
const NEW_ORIGIN = `https://${NEW_HOST}`;
const BASE = process.env.EXPO_BASE_URL ?? '';
/** On once howzitstudio.com serves the app: until then the old address carries on as before. */
const MOVE_LIVE = false;
/** The new address takes a log carried in its link after this. */
export const CARRIED = '#move=';

const host = () => (typeof window === 'undefined' ? '' : window.location.hostname);

// Testing on this computer, localhost stands in for the old address and 127.0.0.1 for the new.
/** The old address, which asks everyone to move. */
export const atOldAddress = () => (MOVE_LIVE && host() === OLD_HOST) || (!__DEV__ && host() === 'localhost');

/** The new address, which takes a log brought from the old one. */
export const takesLogs = () => host() === NEW_HOST || (!__DEV__ && host() === '127.0.0.1');

/** The app at the new address. */
export const newAddress = () => (host() === 'localhost' ? `${window.location.protocol}//127.0.0.1:${window.location.port}${BASE}/` : `${NEW_ORIGIN}${BASE}/`);

/** Everything Bloom Planner keeps in this browser, by name without the prefix. */
export function readLog(): LogItems {
  const items: LogItems = {};
  for (const key of Object.keys(localStorage)) {
    const value = key.startsWith(PREFIX) ? localStorage.getItem(key) : null;
    if (value != null) items[key.slice(PREFIX.length)] = value;
  }
  return items;
}

/** Whether there's a log here (a profile: set up, with or without days logged). */
export const hasLog = () => localStorage.getItem(`${PREFIX}kv:profile`) != null;

/** Puts a brought log in place of whatever was here. */
export function writeLog(items: LogItems) {
  for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  for (const [name, value] of Object.entries(items)) localStorage.setItem(PREFIX + name, value);
}

/** Copies text, from a tap (browsers only allow it then). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers: through a hidden text box.
  }
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Opens the new address carrying the log (Android and computers keep it from there). */
export function openNewAddress(code: string | null) {
  const url = code ? `${newAddress()}${CARRIED}${code}` : newAddress();
  const opened = window.open(url, '_blank');
  if (opened) opened.opener = null;
  else window.location.href = url;
}

/** A log carried in this page's link, taken out of the link so it isn't saved or shared with it. */
export function takeCarried(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith(CARRIED)) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return hash.slice(CARRIED.length);
}
