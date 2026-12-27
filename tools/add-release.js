// Puts a new version at the top of the app's What's New list (src/data/releases.json):
//   node tools/add-release.js 1.11.0 C:\path\notes.txt
// tools/release.ps1 runs this with the release's own notes (one change a line, "Title: what it does"),
// so the list in the app always has the version it's in. Running it again replaces that version's entry.
const fs = require('fs');
const path = require('path');

const LIST = path.join(__dirname, '..', 'src', 'data', 'releases.json');

/** A change as a sentence: a capital first, a stop at the end. */
const sentence = (s) => {
  const text = s.trim();
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.');
};

/** "Title: what it does" as { title, text }; a line with no short title is just { text }. */
function change(line) {
  const plain = line.replace(/^\s*(?:[-*]\s+)+/, '').trim();
  const m = /^\*\*(.+?):?\*\*:?\s*(.+)$/.exec(plain) ?? /^([^:]{2,32}):\s+(.+)$/.exec(plain);
  return m ? { title: m[1].trim(), text: sentence(m[2]) } : { text: sentence(plain) };
}

/** The list with this version first, and only once. */
function withRelease(list, version, date, lines) {
  const changes = lines.filter((l) => l.trim()).map(change);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not a version like 1.11.0`);
  if (!changes.length) throw new Error('The notes have no changes in them');
  return [{ version, date, changes }, ...list.filter((r) => r.version !== version)];
}

module.exports = { change, sentence, withRelease };

if (require.main === module) {
  const [version, notes] = process.argv.slice(2);
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const list = withRelease(JSON.parse(fs.readFileSync(LIST, 'utf8')), version, date, fs.readFileSync(notes, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/));
  fs.writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
  console.log(`What's New: ${version} added (${list[0].changes.length} changes).`);
}
