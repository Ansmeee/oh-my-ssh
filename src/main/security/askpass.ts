import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const ASKPASS_SCRIPT = `#!/usr/bin/env node
const fs = require('node:fs');
const file = process.env.SSH_TUNNEL_ASKPASS_FILE;
if (!file) process.exit(1);
try {
  const secret = fs.readFileSync(file, 'utf8');
  process.stdout.write(secret);
} catch {
  process.exit(1);
}
`;

export function ensureAskpassHelper(dir: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const scriptPath = path.join(dir, 'askpass.cjs');
  fs.writeFileSync(scriptPath, ASKPASS_SCRIPT, { mode: 0o700 });
  if (process.platform === 'win32') {
    const cmdPath = path.join(dir, 'askpass.cmd');
    fs.writeFileSync(
      cmdPath,
      `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" "${scriptPath}" %*\r\n`,
      { mode: 0o700 },
    );
    return cmdPath;
  }
  const shPath = path.join(dir, 'askpass.sh');
  fs.writeFileSync(
    shPath,
    `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec "${process.execPath}" "${scriptPath}" "$@"\n`,
    { mode: 0o700 },
  );
  return shPath;
}

export function createPassphraseFile(secret: string): string {
  const file = path.join(os.tmpdir(), `stm-askpass-${randomUUID()}`);
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return file;
}

export function buildAskpassEnv(helperPath: string, secretFile: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    SSH_ASKPASS: helperPath,
    SSH_ASKPASS_REQUIRE: 'force',
    SSH_TUNNEL_ASKPASS_FILE: secretFile,
    DISPLAY: process.env.DISPLAY || ':0',
  };
}
