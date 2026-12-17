import { packLog, unpackLog, type LogItems } from '../moveCode';

/** A web app's storage, as it keeps it: about two years of days. */
function aLog(days = 730): LogItems {
  const entries: Record<string, unknown> = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    entries[d] = { date: d, steps: 8000 + ((i * 37) % 5000), flowers: 3000 + ((i * 53) % 2000), leveledUp: i % 40 === 0 };
  }
  return {
    entries: JSON.stringify(entries),
    seasons: JSON.stringify([{ month: 0, rideable: 0.4 }]),
    overrides: '{}',
    'kv:profile': JSON.stringify({ currentLevel: 110, goalLevel: 130, goalDate: '2028-02-15', startDate: '2025-01-01' }),
    'kv:settings': JSON.stringify({ temp: 'F', logMode: 'left' }),
  };
}

describe('carrying a log to the new address', () => {
  it('comes back as it went, with its days and goal', async () => {
    const items = aLog();
    const code = await packLog(items);
    expect(code).toMatch(/^BPLOG1\.[zp][A-Za-z0-9_-]+$/);
    const back = await unpackLog(code);
    expect(back).toEqual({ items, days: 730, goalDate: '2028-02-15' });
  });

  it('is short enough for a link: two years of days in well under 100 kB', async () => {
    const code = await packLog(aLog());
    expect(code.length).toBeLessThan(100_000);
  });

  it('reads it pasted with more around it, or broken over lines', async () => {
    const items = aLog(30);
    const code = await packLog(items);
    const wrapped = code.replace(/(.{60})/g, '$1\n');
    for (const pasted of [`  ${code}\n`, `https://howzitstudio.com/bloom-planner/app/#move=${code}`, wrapped]) {
      expect((await unpackLog(pasted))?.items).toEqual(items);
    }
  });

  it('reads one carried uncompressed (a browser that cannot compress)', async () => {
    const items = aLog(5);
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, items }));
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let text = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
      text += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : '');
    }
    expect((await unpackLog(`BPLOG1.p${text}`))?.items).toEqual(items);
  });

  it("takes nothing that isn't a whole Bloom Planner log", async () => {
    const code = await packLog(aLog(30));
    expect(await unpackLog('hello')).toBeNull();
    expect(await unpackLog('')).toBeNull();
    expect(await unpackLog(code.slice(0, code.length - 20))).toBeNull();
    const pack = async (data: unknown) => {
      const bytes = new TextEncoder().encode(JSON.stringify(data));
      return `BPLOG1.p${Buffer.from(bytes).toString('base64url')}`;
    };
    const profile = aLog(1)['kv:profile'];
    // Only the names Bloom Planner stores, every value JSON, and a profile.
    expect(await unpackLog(await pack({ v: 1, items: { 'kv:profile': profile, 'turtle-racing:save': '{}' } }))).toBeNull();
    expect(await unpackLog(await pack({ v: 1, items: { 'kv:profile': profile, 'kv:../x': '{}' } }))).toBeNull();
    expect(await unpackLog(await pack({ v: 1, items: { 'kv:profile': profile, entries: 'not json' } }))).toBeNull();
    expect(await unpackLog(await pack({ v: 1, items: { 'kv:profile': profile, entries: 5 } }))).toBeNull();
    expect(await unpackLog(await pack({ v: 1, items: { entries: '{}' } }))).toBeNull();
    expect(await unpackLog(await pack({ v: 2, items: { 'kv:profile': profile } }))).toBeNull();
    expect(await unpackLog(await pack({ v: 1, items: { 'kv:profile': profile } }))).toEqual({ items: { 'kv:profile': profile }, days: 0, goalDate: '2028-02-15' });
  });
});
