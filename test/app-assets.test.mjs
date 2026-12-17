import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const APPS_DIR = path.resolve('src/app');
const SKIPPED = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#|\{)/i;
// Audio is kept out of the repository on purpose (.gitignore)
const NOT_IN_REPO = /\.(?:mp3|ogg|wav|m4a)$/i;
// Partials nothing loads: their references were never valid (hero.jpg and slideplayer.css do not exist)
const UNUSED_LEFTOVERS = new Set([
  'spaceface-old/scenes/promo.html -> ./hero.jpg',
  'spaceface-old/scenes/slideplayer.html -> ./slideplayer.css',
]);

function walk(dir, predicate, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, predicate, found);
    else if (predicate(full)) found.push(full);
  }
  return found;
}

/** Relative URLs a file refers to: src/poster/href/data-src/srcset attributes and CSS url()/@import */
function references(file) {
  // Commented-out code does not load anything
  const text = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const urls = [];
  const add = (value) => {
    const url = value.trim().split(/[?#]/)[0];
    if (url && !SKIPPED.test(url) && !NOT_IN_REPO.test(url)) urls.push(url);
  };

  if (file.endsWith('.html')) {
    for (const m of text.matchAll(/\b(?:src|poster|data-src)=(["'])([^"']*)\1/gi)) add(m[2]);
    for (const m of text.matchAll(/<(?:link|image|use|feImage)\b[^>]*>/gi)) {
      for (const h of m[0].matchAll(/\b(?:xlink:)?href=(["'])([^"']*)\1/gi)) {
        if (!/^<link\b/i.test(m[0]) || /\brel\s*=\s*["']?[^"'>]*\b(?:stylesheet|icon)\b/i.test(m[0])) add(h[2]);
      }
    }
    for (const m of text.matchAll(/\bsrcset=(["'])([^"']*)\1/gi)) {
      for (const candidate of m[2].split(/,\s+/)) add(candidate.trim().split(/\s+/)[0]);
    }
  }
  for (const m of text.matchAll(/url\(\s*(?:(["'])([^"']+)\1|([^)"']+))\s*\)/gi)) add(m[2] ?? m[3]);
  for (const m of text.matchAll(/@import\s+(["'])([^"']+)\1/gi)) add(m[2]);
  return urls;
}

const apps = fs
  .readdirSync(APPS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(APPS_DIR, entry.name, 'index.html')));

for (const app of apps) {
  test(`${app.name}: every relative asset reference exists`, () => {
    const appDir = path.join(APPS_DIR, app.name);
    const files = walk(appDir, (f) => /\.(?:html|css)$/.test(f));
    const missing = [];

    for (const file of files) {
      for (const url of references(file)) {
        // The page's own script is built into pulsar/, it is not a source file
        if (/^\.\/pulsar\//.test(url)) continue;
        if (!fs.existsSync(path.resolve(path.dirname(file), url))) {
          const relativeFile = path.relative(appDir, file).split(path.sep).join('/');
          missing.push(`${relativeFile} -> ${url}`);
        }
      }
    }
    assert.deepEqual(
      missing.filter((entry) => !UNUSED_LEFTOVERS.has(`${app.name}/${entry}`)),
      []
    );
  });

  test(`${app.name}: partials named in the code exist`, () => {
    const appDir = path.join(APPS_DIR, app.name);
    const missing = [];
    for (const file of walk(appDir, (f) => f.endsWith('.ts'))) {
      const text = fs.readFileSync(file, 'utf8');
      for (const m of text.matchAll(/["'`](\.\/[^"'`\s]+\.html)["'`]/g)) {
        if (!fs.existsSync(path.join(appDir, m[1]))) missing.push(`${path.relative(appDir, file)} -> ${m[1]}`);
      }
    }
    assert.deepEqual(missing, []);
  });
}
