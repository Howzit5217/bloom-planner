/// <reference types="node" />
import fs from 'fs';
import path from 'path';

/**
 * On the web, Skia's Canvas hands its style straight to the page, so a list of styles throws and
 * leaves the screen blank (1.9.5 to 1.10.2: Settings and setup). Android takes either.
 */
it('gives no Canvas a list of styles', () => {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== '__tests__') walk(p);
      } else if (e.name.endsWith('.tsx') && /<Canvas\b[^>]*\bstyle=\{\s*\[/.test(fs.readFileSync(p, 'utf8'))) found.push(e.name);
    }
  };
  walk(path.join(__dirname, '..', '..'));
  expect(found).toEqual([]);
});
