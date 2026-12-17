import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { flattenCompiledApp, rewriteImports, rewriteSourceMap } from '../bin/flatten-app.mjs';

function write(root, file, content) {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/**
 * Follows relative imports from a file and reports files that do not exist.
 * It reads the code instead of running it, so it behaves the same on every Node version.
 */
function importGraph(entry) {
  const seen = new Set();
  const missing = [];
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!fs.existsSync(file)) {
      missing.push(file);
      continue;
    }
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\b(?:from\s*|import\s*\(?\s*)(["'])(\.{1,2}\/[^"'\n]+)\1/g)) {
      queue.push(path.resolve(path.dirname(file), match[2]));
    }
  }
  return { seen, missing };
}

/** A compiled tree like tsc produces it, with an app that has subfolders */
function compiledTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsar-flatten-'));
  const pulsar = path.join(root, 'public', 'pulsar');
  write(pulsar, 'os/launcher.js', "export const launcher = 'launcher';\n");
  write(pulsar, 'lib/math.js', "export const math = 'math';\n");
  write(pulsar, 'app/a/boot.js', [
    "import { launcher } from '../../os/launcher.js';",
    "import { helper } from './ui/helper.js';",
    "import { local } from './ui/lib/local.js';",
    "export const result = [launcher, helper, local];",
    "export const partial = './scenes/p.html';",
    "//# sourceMappingURL=boot.js.map",
    ''
  ].join('\n'));
  write(pulsar, 'app/a/ui/helper.js', [
    "import { math } from '../../../lib/math.js';",
    "export const helper = math;",
    "export const lazy = () => import('../../../os/launcher.js');",
    ''
  ].join('\n'));
  write(pulsar, 'app/a/ui/lib/local.js', "export const local = 'local';\n");
  write(pulsar, 'app/a/boot.d.ts', "export declare const x: typeof import('../../os/launcher.js').launcher;\n");
  write(pulsar, 'app/a/boot.js.map', JSON.stringify({ version: 3, sources: ['../../../../src/app/a/boot.ts'] }));
  write(pulsar, 'app/a/ui/helper.js.map', JSON.stringify({ version: 3, sources: ['../../../../../src/app/a/ui/helper.ts'] }));
  write(pulsar, 'app/b/boot.js', "export const other = true;\n");
  return { root, apps: path.join(pulsar, 'app') };
}

test('flattening moves the app up and keeps imports of any depth working', () => {
  const { root, apps } = compiledTree();
  flattenCompiledApp(apps, 'a');

  assert.deepEqual(fs.readdirSync(apps).sort(), ['boot.d.ts', 'boot.js', 'boot.js.map', 'ui']);

  const boot = fs.readFileSync(path.join(apps, 'boot.js'), 'utf8');
  assert.match(boot, /from '\.\.\/os\/launcher\.js'/);
  assert.match(boot, /from '\.\/ui\/helper\.js'/, 'imports inside the app are untouched');
  assert.match(boot, /'\.\/ui\/lib\/local\.js'/, 'a folder named like a shared one stays local');
  assert.match(boot, /'\.\/scenes\/p\.html'/, 'URL strings are untouched');

  const helper = fs.readFileSync(path.join(apps, 'ui', 'helper.js'), 'utf8');
  assert.match(helper, /from '\.\.\/\.\.\/lib\/math\.js'/);
  assert.match(helper, /import\('\.\.\/\.\.\/os\/launcher\.js'\)/);
  assert.match(fs.readFileSync(path.join(apps, 'boot.d.ts'), 'utf8'), /import\('\.\.\/os\/launcher\.js'\)/);

  // Every import, however deep, must lead to a file that exists
  const { seen, missing } = importGraph(path.join(apps, 'boot.js'));
  assert.deepEqual(missing, []);
  for (const expected of ['os/launcher.js', 'lib/math.js', 'app/ui/helper.js', 'app/ui/lib/local.js']) {
    assert.ok([...seen].some((file) => file.endsWith(path.join('pulsar', expected))), `${expected} is reached`);
  }

  fs.rmSync(root, { recursive: true, force: true });
});

test('source maps point at the source from their new location', () => {
  const { root, apps } = compiledTree();
  flattenCompiledApp(apps, 'a');

  const boot = JSON.parse(fs.readFileSync(path.join(apps, 'boot.js.map'), 'utf8'));
  assert.deepEqual(boot.sources, ['../../../src/app/a/boot.ts']);
  assert.equal(path.resolve(apps, boot.sources[0]), path.join(root, 'src', 'app', 'a', 'boot.ts'));

  const helper = JSON.parse(fs.readFileSync(path.join(apps, 'ui', 'helper.js.map'), 'utf8'));
  assert.deepEqual(helper.sources, ['../../../../src/app/a/ui/helper.ts']);
  fs.rmSync(root, { recursive: true, force: true });
});

test('an app may contain a folder named like itself', () => {
  const { root, apps } = compiledTree();
  write(path.dirname(apps), 'app/a/a/inner.js', "export const inner = 1;\n");
  flattenCompiledApp(apps, 'a');
  assert.ok(fs.existsSync(path.join(apps, 'a', 'inner.js')));
  fs.rmSync(root, { recursive: true, force: true });
});

test('a missing app is reported', () => {
  const { root, apps } = compiledTree();
  assert.throws(() => flattenCompiledApp(apps, 'nope'), /Missing compiled app/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('rewriteImports and rewriteSourceMap leave unrelated input alone', () => {
  const app = path.join(os.tmpdir(), 'x', 'app', 'a');
  const apps = path.dirname(app);
  assert.equal(rewriteImports("import 'lodash';\nconst a = './x.js';", app, apps, app), "import 'lodash';\nconst a = './x.js';");
  assert.equal(rewriteSourceMap('not json', app, apps), 'not json');
  assert.equal(rewriteSourceMap(JSON.stringify({ sources: ['https://x/y.ts'] }), app, apps), JSON.stringify({ sources: ['https://x/y.ts'] }));
});
