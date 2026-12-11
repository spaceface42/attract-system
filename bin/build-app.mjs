import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const appName = process.argv[2];

if (!appName) {
  console.error('Usage: node bin/build-app.mjs <app-name>');
  process.exit(1);
}

const appSrcDir = path.resolve('src/app', appName);
const publicDir = path.resolve('public');

if (!fs.existsSync(appSrcDir)) {
  console.error(`App directory not found: ${appSrcDir}`);
  process.exit(1);
}

// 1. Wipe public/ and recompile TypeScript (src/ -> public/dist/)
fs.rmSync(publicDir, { recursive: true, force: true });
execFileSync('npx', ['tsc'], { stdio: 'inherit', shell: true });

// 2. Copy all static files & folders from src/app/<app>/ into public/, skipping .ts files
fs.cpSync(appSrcDir, publicDir, {
  recursive: true,
  filter: (src) => !src.endsWith('.ts') && !src.endsWith('.tsx')
});

const indexPath = path.join(publicDir, 'index.html');
const indexHtml = fs.readFileSync(indexPath, 'utf8');
const moduleMatch = indexHtml.match(/<script[^>]+type=["']module["'][^>]+src=["']([^"']+)["']/i);

if (!moduleMatch) {
  throw new Error(`No module entrypoint found in ${indexPath}`);
}

const entrypoint = path.resolve(publicDir, moduleMatch[1]);
if (!fs.existsSync(entrypoint)) {
  throw new Error(`Missing compiled entrypoint: ${entrypoint}`);
}

console.log(`Built ${appName}: ${path.relative(process.cwd(), indexPath)} → ${moduleMatch[1]}`);
