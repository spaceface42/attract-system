import fs from 'node:fs';
import path from 'node:path';

/**
 * tsc compiles src/ to <public>/pulsar/{os,programs,drivers,lib,app/<name>}.
 * Flattening keeps the shared runtime and moves the selected app up one
 * level, so the page loads ./pulsar/app/boot.js whatever the app is called.
 * Imports and source maps that pointed out of the app are rewritten for the
 * new location, at any depth.
 */
export function flattenCompiledApp(compiledAppsDir, name) {
  const selected = path.join(compiledAppsDir, name);
  if (!fs.existsSync(selected)) {
    throw new Error(`Missing compiled app: ${selected}`);
  }

  for (const entry of fs.readdirSync(compiledAppsDir)) {
    if (entry !== name) fs.rmSync(path.join(compiledAppsDir, entry), { recursive: true, force: true });
  }

  // Rewrite while the files are still where tsc put them
  rewriteTree(selected, selected, compiledAppsDir);

  // Through a temporary folder, so an app may contain a folder named like itself
  const temp = path.join(compiledAppsDir, `.flatten-${name}`);
  fs.renameSync(selected, temp);
  for (const entry of fs.readdirSync(temp)) {
    fs.renameSync(path.join(temp, entry), path.join(compiledAppsDir, entry));
  }
  fs.rmSync(temp, { recursive: true, force: true });
}

function rewriteTree(dir, appDir, newAppDir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      rewriteTree(full, appDir, newAppDir);
      continue;
    }

    const newDir = path.join(newAppDir, path.relative(appDir, dir));
    const isCode = entry.name.endsWith('.js') || entry.name.endsWith('.d.ts');
    if (!isCode && !entry.name.endsWith('.map')) continue;

    const source = fs.readFileSync(full, 'utf8');
    const rewritten = isCode
      ? rewriteImports(source, dir, newDir, appDir)
      : rewriteSourceMap(source, dir, newDir);
    if (rewritten !== source) fs.writeFileSync(full, rewritten, 'utf8');
  }
}

const IMPORT_PATTERN = /\b(from\s*|import\s*\(?\s*)(["'])(\.{1,2}\/[^"'\n]+)\2/g;

/** Points imports that leave the app at the same file from the new location */
export function rewriteImports(source, oldDir, newDir, appDir) {
  return source.replace(IMPORT_PATTERN, (match, lead, quote, specifier) => {
    const target = path.resolve(oldDir, specifier);
    if (isInside(appDir, target)) return match; // moves together with this file
    return `${lead}${quote}${relativeSpecifier(newDir, target)}${quote}`;
  });
}

/** Source map paths are relative to the map file, which has moved */
export function rewriteSourceMap(json, oldDir, newDir) {
  let map;
  try {
    map = JSON.parse(json);
  } catch {
    return json;
  }
  if (!Array.isArray(map.sources)) return json;

  map.sources = map.sources.map((source) =>
    /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(source)
      ? source
      : toPosix(path.relative(newDir, path.resolve(oldDir, source)))
  );
  return JSON.stringify(map);
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function relativeSpecifier(fromDir, target) {
  const relative = toPosix(path.relative(fromDir, target));
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}
