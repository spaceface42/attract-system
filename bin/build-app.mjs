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