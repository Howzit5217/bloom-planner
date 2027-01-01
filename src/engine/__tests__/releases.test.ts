/// <reference types="node" />
import fs from 'fs';
import path from 'path';
import app from '../../../app.json';
import releases from '../../data/releases.json';
import { compareBuilds, parseBuild } from '../version';
import { change, withRelease } from '../../../tools/add-release';
import { BRITISH } from '../../i18n/__tests__/british';

describe("the What's New list", () => {
  it('starts with the version the app is at', () => {
    expect(releases[0].version).toBe(app.expo.version);
  });

  it('has every version once, newest first, each with its day and changes', () => {
    releases.forEach((r, i) => {
      expect(r.date).toMatch(/^202\d-[01]\d-[0-3]\d$/);
      expect(r.changes.length).toBeGreaterThan(0);
      for (const c of r.changes) expect(c.text).toMatch(/^\S.*[.!?]$/);
      if (i === 0) return;
      expect(compareBuilds(parseBuild(releases[i - 1].version)!, parseBuild(r.version)!)).toBeGreaterThan(0);
      expect(releases[i - 1].date >= r.date).toBe(true);
    });
    expect(releases[releases.length - 1].version).toBe('1.0.0');
  });

  it('is in US English', () => {
    expect(releases.flatMap((r) => r.changes).map((c) => c.text).filter((text) => BRITISH.test(text))).toEqual([]);
  });

  it('sends nobody to GitHub, here or anywhere in the app', () => {
    expect(JSON.stringify(releases)).not.toMatch(/github|https?:/i);
    const linked: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') walk(p);
        } else if (/\.tsx?$/.test(e.name) && /https:\/\/(?:www\.)?github\.com/.test(fs.readFileSync(p, 'utf8'))) linked.push(p);
      }
    };
    walk(path.join(__dirname, '..', '..'));
    expect(linked).toEqual([]);
  });

  it("takes a new release's notes as they're written, and replaces a version added twice", () => {
    expect(change('Cleaner App Icon: the stars are gone')).toEqual({ title: 'Cleaner App Icon', text: 'The stars are gone.' });
    expect(change('- **Faster Opening:** the app opens sooner.')).toEqual({ title: 'Faster Opening', text: 'The app opens sooner.' });
    expect(change('- fill in a missed day')).toEqual({ text: 'Fill in a missed day.' });
    const once = withRelease([{ version: '1.0.0', date: '2026-01-01', changes: [{ text: 'First.' }] }], '1.1.0', '2026-01-02', ['Old Name: old text', '']);
    const twice = withRelease(once, '1.1.0', '2026-01-03', ['New Name: new text']);
    expect(twice.map((r: { version: string }) => r.version)).toEqual(['1.1.0', '1.0.0']);
    expect(twice[0]).toEqual({ version: '1.1.0', date: '2026-01-03', changes: [{ title: 'New Name', text: 'New text.' }] });
    expect(() => withRelease(once, '1.2', '2026-01-03', ['a'])).toThrow();
    expect(() => withRelease(once, '1.2.0', '2026-01-03', [''])).toThrow();
  });
});
