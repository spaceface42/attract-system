import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const appName = process.argv[2];
const shouldEmbed = process.argv.includes('--embed');

if (!appName) {
  console.error('Usage: node bin/build-app.mjs <app-name> [--embed]');
  process.exit(1);
}

const appSrcDir = path.resolve('src/app', appName);
const publicDir = path.resolve('public');

if (!fs.existsSync(appSrcDir)) {
  console.error(`App directory not found: ${appSrcDir}`);
  process.exit(1);
}

// 1. Wipe public/ and recompile TypeScript (src/ -> public/pulsar/)
fs.rmSync(publicDir, { recursive: true, force: true });
execSync('npx tsc', { stdio: 'inherit' });

// Keep shared runtime modules, but expose only the selected app as app/boot.js.
flattenCompiledApp(appName);

// 2. Copy all static files & folders from src/app/<app>/ into public/, skipping .ts/.tsx
fs.cpSync(appSrcDir, publicDir, {
  recursive: true,
  filter: (src) => !src.endsWith('.ts') && !src.endsWith('.tsx')
});

// 3. Verify index.html and its compiled ES module entrypoint
const indexPath = path.join(publicDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  throw new Error(`Missing index.html in ${appSrcDir}`);
}

let indexHtml = fs.readFileSync(indexPath, 'utf8');
indexHtml = indexHtml.replace(
  /(src=["']\.\/pulsar\/app\/)(?:[^/"']+\/)?(boot\.js["'])/i,
  '$1$2'
);
fs.writeFileSync(indexPath, indexHtml, 'utf8');

const moduleMatch = indexHtml.match(
  /<script[^>]+type=["']module["'][^>]+src=["']([^"']+)["']/i
);

if (!moduleMatch) {
  throw new Error(`No <script type="module" src="..."> entrypoint found in ${indexPath}`);
}

const cleanSrc = moduleMatch[1].replace(/^\.?\//, '');
const entrypoint = path.resolve(publicDir, cleanSrc);
if (!fs.existsSync(entrypoint)) {
  throw new Error(`Missing compiled entrypoint: ${entrypoint}`);
}

// 4. Embed partials into public/index.html when --embed is passed
if (shouldEmbed) {
  indexHtml = embedPartialsIntoIndex(indexHtml, publicDir);
  fs.writeFileSync(indexPath, indexHtml, 'utf8');
}

console.log(
  `Built ${appName}${shouldEmbed ? ' (embedded partials)' : ''}: ${path.relative(process.cwd(), indexPath)} -> ${moduleMatch[1]}`
);

function flattenCompiledApp(name) {
  const compiledAppsDir = path.join(publicDir, 'pulsar', 'app');
  const selectedAppDir = path.join(compiledAppsDir, name);

  if (!fs.existsSync(selectedAppDir)) {
    throw new Error(`Missing compiled app: ${selectedAppDir}`);
  }

  for (const entry of fs.readdirSync(compiledAppsDir)) {
    if (entry !== name) fs.rmSync(path.join(compiledAppsDir, entry), { recursive: true, force: true });
  }

  for (const entry of fs.readdirSync(selectedAppDir)) {
    const source = path.join(selectedAppDir, entry);
    const target = path.join(compiledAppsDir, entry);
    fs.renameSync(source, target);
    rewriteAppImports(target);
  }
  fs.rmSync(selectedAppDir, { recursive: true, force: true });
}

function rewriteAppImports(filePath) {
  if (fs.statSync(filePath).isDirectory()) {
    for (const entry of fs.readdirSync(filePath)) {
      rewriteAppImports(path.join(filePath, entry));
    }
    return;
  }
  if (!filePath.endsWith('.js')) return;
  const source = fs.readFileSync(filePath, 'utf8');
  const rewritten = source.replace(
    /(["'])\.\.\/\.\.\/(os|programs|drivers|lib)\//g,
    '$1../$2/'
  );
  if (rewritten !== source) fs.writeFileSync(filePath, rewritten, 'utf8');
}

function embedPartialsIntoIndex(html, rootDir) {
  const embeddedFiles = new Set();

  // A. Replace <html-partial src="..."> tags directly in index.html
  html = html.replace(
    /<html-partial\b([^>]*?)\bsrc=(["'])([^"']+)\2([^>]*)>\s*<\/html-partial>/gi,
    (fullMatch, before, _q, rawSrc, after) => {
      const cleanRel = rawSrc.replace(/^\.?\//, '');
      const filePath = path.resolve(rootDir, cleanRel);
      if (!fs.existsSync(filePath)) return fullMatch;

      const content = rebasePartialHtml(fs.readFileSync(filePath, 'utf8'), cleanRel);
      embeddedFiles.add(filePath);

      const attrs = `${before} ${after}`;
      if (/\bshadow\b/i.test(attrs)) {
        return `<div class="embedded-partial"><template shadowrootmode="open">${content}</template></div>`;
      }
      if (/\bkeep-host\b/i.test(attrs)) {
        return `<div data-embedded-partial="${rawSrc}">${content}</div>`;
      }
      return content;
    }
  );

  // B. Bundle all remaining .html partial files (used by createHtmlPartialScene) as <template> tags
  const partialFiles = collectHtmlPartials(rootDir, rootDir);
  const templates = [];

  for (const filePath of partialFiles) {
    const relPosix = path.relative(rootDir, filePath).split(path.sep).join('/');
    const rebased = rebasePartialHtml(fs.readFileSync(filePath, 'utf8'), relPosix);
    templates.push(`<template id="partial:./${relPosix}">\n${rebased}\n</template>`);
    embeddedFiles.add(filePath);
  }

  for (const filePath of embeddedFiles) {
    fs.rmSync(filePath, { force: true });
  }

  if (templates.length > 0) {
    const bundle = `\n  <!-- Embedded HTML Partials -->\n  ${templates.join('\n  ')}\n`;
    html = html.includes('</body>')
      ? html.replace('</body>', () => `${bundle}</body>`)
      : html + bundle;
  }

  return html;
}

function collectHtmlPartials(dir, rootDir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'pulsar' || entry.name === 'dist') continue;
      results.push(...collectHtmlPartials(full, rootDir));
    } else if (entry.isFile() && entry.name.endsWith('.html') && full !== path.join(rootDir, 'index.html')) {
      results.push(full);
    }
  }
  return results;
}

function rebasePartialHtml(content, relPosix) {
  const dir = path.posix.dirname(relPosix);
  if (dir === '.') return content;

  const rebase = (val) => {
    const trimmed = val.trim();
    if (!trimmed || trimmed.startsWith('/') || /^(?:[a-z]+:|\/\/|#|data:|blob:)/i.test(trimmed)) {
      return val;
    }
    return `./${path.posix.join(dir, trimmed)}`;
  };

  return content
    .replace(
      /\b(src|href|poster|data-src)=(["'])([^"']+)\2/gi,
      (_m, attr, q, val) => `${attr}=${q}${rebase(val)}${q}`
    )
    .replace(/url\(\s*(?:(["'])([^"']+)\1|([^)"']+))\s*\)/gi, (m, q, quoted, bare) => {
      const raw = (quoted ?? bare ?? '').trim();
      if (!raw) return m;
      const next = rebase(raw);
      return q ? `url(${q}${next}${q})` : `url(${next})`;
    });
}
