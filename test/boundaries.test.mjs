import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('os/ and drivers/ never import a program', () => {
  for (const dir of ['src/os', 'src/drivers']) {
    for (const file of fs.readdirSync(dir)) {
      const source = fs.readFileSync(`${dir}/${file}`, 'utf8');
      assert.doesNotMatch(source, /(from|import)\s*\(?\s*'[^']*programs\//, `${dir}/${file}`);
      assert.doesNotMatch(source, /'\.\/ascii-cursor/, `${dir}/${file}`);
    }
  }
});

test('lib/ depends on nothing outside itself', () => {
  for (const file of fs.readdirSync('src/lib')) {
    const source = fs.readFileSync(`src/lib/${file}`, 'utf8');
    assert.doesNotMatch(source, /from\s*'\.\.\//, `src/lib/${file}`);
  }
});
