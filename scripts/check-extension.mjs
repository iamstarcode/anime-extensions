#!/usr/bin/env node
import path from 'node:path';
import { validateExtensionDir } from './harness.mjs';

const dirs = process.argv.slice(2);
if (!dirs.length) {
  console.error('usage: node scripts/check-extension.mjs <package-dir> [...]');
  process.exit(2);
}
try {
  for (const dir of dirs) {
    const { manifest } = validateExtensionDir(path.resolve(dir));
    console.log(`ok ${manifest.id} v${manifest.version}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
