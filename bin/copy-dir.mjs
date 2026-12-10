import fs from 'node:fs';
import path from 'node:path';

const [, , sourceArg, targetArg] = process.argv;

if (!sourceArg || !targetArg) {
  console.error('Usage: node scripts/copy-dir.mjs <source> <target>');
  process.exit(1);
}

const sourcePath = path.resolve(sourceArg);
const targetPath = path.resolve(targetArg);

if (!fs.existsSync(sourcePath)) {
  process.exit(0);
}

fs.mkdirSync(path.dirname(targetPath), { recursive: true });
fs.cpSync(sourcePath, targetPath, { recursive: true, force: true });