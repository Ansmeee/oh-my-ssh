import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stampPath = path.join(root, 'node_modules', '.native-abi');
const target = process.argv[2];

if (target !== 'node' && target !== 'electron') {
  console.error('Usage: node scripts/rebuild-native.mjs <node|electron>');
  process.exit(1);
}

function currentStamp() {
  if (!existsSync(stampPath)) return '';
  return readFileSync(stampPath, 'utf8').trim();
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: false,
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (currentStamp() === target) {
  process.exit(0);
}

if (target === 'node') {
  run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['rebuild', 'better-sqlite3']);
} else {
  const require = createRequire(import.meta.url);
  const electronPkg = require(path.join(root, 'node_modules', 'electron', 'package.json'));
  run(process.execPath, [
    path.join(root, 'node_modules', '@electron', 'rebuild', 'lib', 'cli.js'),
    '--version',
    electronPkg.version,
    '--force',
    '--which-module',
    'better-sqlite3',
  ]);
}

writeFileSync(stampPath, `${target}\n`);
