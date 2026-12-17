/**
 * A web app's log, carried from one address to another as text. Browsers keep each address's
 * storage apart (and an iPhone's Home Screen app apart from Safari), so moving Bloom Planner to a
 * new address takes the log along this way: in the link that opens the new address, and on the
 * clipboard to paste into the new Home Screen app.
 *
 * The text is "BPLOG1." then "z" and the log deflated, or "p" and the log as it is (a browser that
 * can't compress), in URL-safe base64. Only the names Bloom Planner stores are read back, and every
 * value must be JSON, so a made-up text can't put anything else in the browser.
 */

/** A stored item's name (after the app's "bloom-planner:" prefix) and its stored JSON text. */
export type LogItems = Record<string, string>;

export interface CarriedLog {
  items: LogItems;
  /** Days in the log. */
  days: number;
  /** The goal date the profile was saved with, when it has one. */
  goalDate: string | null;
}

const HEAD = 'BPLOG1.';
const FOUND = /BPLOG1\.([zp])([A-Za-z0-9_-]+)/;
const NAME_OK = /^(entries|overrides|seasons|kv:[A-Za-z0-9_.-]{1,64})$/;
/** Far beyond any real log (a year of days is well under 100 kB): a text this long isn't one. */
const MAX_JSON = 8_000_000;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

function fromBase64(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (const ch of text) {
    const v = B64.indexOf(ch);
    if (v < 0) return null;
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (value >> bits) & 255;
    }
  }
  return out.subarray(0, o);
}

const canCompress = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function' && typeof Response === 'function' && typeof Blob === 'function';

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

/** The log as text to carry. */
export async function packLog(items: LogItems): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, items }));
  if (canCompress()) {
    try {
      return `${HEAD}z${toBase64(await through(json, new CompressionStream('deflate-raw')))}`;
    } catch {
      // Compressing failed: carried as it is.
    }
  }
  return `${HEAD}p${toBase64(json)}`;
}

/**
 * The log in a carried text: the text alone, or pasted with more around it (the whole link, say).
 * Null when it isn't one, or it's damaged.
 */
export async function unpackLog(text: string): Promise<CarriedLog | null> {
  const m = FOUND.exec(text.replace(/\s+/g, ''));
  if (!m) return null;
  let bytes = fromBase64(m[2]);
  if (!bytes) return null;
  try {
    if (m[1] === 'z') {
      if (!canCompress()) return null;
      bytes = await through(bytes, new DecompressionStream('deflate-raw'));
    }
    if (bytes.length > MAX_JSON) return null;
    return checked(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

function checked(data: unknown): CarriedLog | null {
  if (!data || typeof data !== 'object' || (data as { v?: unknown }).v !== 1) return null;
  const raw = (data as { items?: unknown }).items;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const items: LogItems = {};
  for (const [name, value] of Object.entries(raw)) {
    if (!NAME_OK.test(name) || typeof value !== 'string') return null;
    try {
      JSON.parse(value);
    } catch {
      return null;
    }
    items[name] = value;
  }
  // A log always has its profile: without one there's nothing to carry.
  const profile = JSON.parse(items['kv:profile'] ?? 'null') as { goalDate?: unknown } | null;
  if (!profile || typeof profile !== 'object') return null;
  const entries = JSON.parse(items.entries ?? '{}') as unknown;
  const days = entries && typeof entries === 'object' ? Object.keys(entries).length : 0;
  return { items, days, goalDate: typeof profile.goalDate === 'string' ? profile.goalDate : null };
}
