#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateExtensionDir } from './harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requested = process.argv.slice(2);
const packageDirs = requested.length
  ? requested.map((id) => path.join(root, id))
  : fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, entry.name, 'manifest.json')))
      .map((entry) => path.join(root, entry.name));

if (!packageDirs.length) {
  console.error('no extension packages found');
  process.exit(1);
}

try {
  for (const dir of packageDirs) {
    const { manifest } = validateExtensionDir(dir);
    console.log(`registered ${manifest.id} v${manifest.version}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const testsDir = path.join(root, 'tests');
if (fs.existsSync(testsDir)) {
  const tests = fs
    .readdirSync(testsDir)
    .filter((name) => name.endsWith('.test.mjs'))
    .map((name) => path.join(testsDir, name));
  if (tests.length) {
    const result = spawnSync(process.execPath, ['--test', ...tests], { cwd: root, stdio: 'inherit' });
    process.exit(result.status ?? 1);
  }
}
