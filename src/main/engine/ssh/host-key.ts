import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../errors';
import { ErrorCodes } from '../../../shared/constants/errors';
import type { HostConfig, HostKeyCandidate } from '../../../shared/types';

function run(executable: string, args: string[], timeoutMs = 12000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new AppError(ErrorCodes.CONNECTION_FAILED, '获取 Host Key 超时'));
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

export function knownHostToken(host: string, port: number): string {
  return port === 22 ? host : `[${host}]:${port}`;
}

export class HostKeyService {
  constructor(
    private readonly knownHostsPath: string,
    private readonly sshKeyscanPath: string,
    private readonly sshKeygenPath: string,
  ) {
    fs.mkdirSync(path.dirname(this.knownHostsPath), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(this.knownHostsPath)) {
      fs.writeFileSync(this.knownHostsPath, '', { mode: 0o600 });
    }
  }

  getKnownHostsPath(): string {
    return this.knownHostsPath;
  }

  hasTrustedKey(host: HostConfig): boolean {
    if (!fs.existsSync(this.knownHostsPath)) return false;
    const content = fs.readFileSync(this.knownHostsPath, 'utf8');
    const token = knownHostToken(host.host, host.port);
    return content.split('\n').some((line) => line.startsWith(`${token} `) || line.startsWith(`${host.host} `));
  }

  async inspect(host: HostConfig): Promise<HostKeyCandidate> {
    const scan = await run(this.sshKeyscanPath, ['-T', '8', '-p', String(host.port), host.host]);
    const lines = scan.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    if (lines.length === 0) {
      throw new AppError(ErrorCodes.CONNECTION_FAILED, '无法获取候选 Host Key，请确认主机可达');
    }

    const keys: HostKeyCandidate['keys'] = [];
    for (const line of lines) {
      const parts = line.split(/\s+/);
      if (parts.length < 3) continue;
      const keyType = parts[1];
      const publicKey = `${parts[1]} ${parts[2]}`;
      const fingerprint = await this.fingerprint(line);
      keys.push({ keyType, fingerprintSha256: fingerprint, publicKey });
    }
    if (keys.length === 0) {
      throw new AppError(ErrorCodes.CONNECTION_FAILED, '候选 Host Key 解析失败');
    }
    return { hostId: host.id, host: host.host, port: host.port, keys };
  }

  async confirm(host: HostConfig): Promise<void> {
    const candidate = await this.inspect(host);
    const existing = fs.existsSync(this.knownHostsPath) ? fs.readFileSync(this.knownHostsPath, 'utf8') : '';
    const token = knownHostToken(host.host, host.port);
    const filtered = existing
      .split('\n')
      .filter((line) => line && !line.startsWith(`${token} `) && !(host.port === 22 && line.startsWith(`${host.host} `)))
      .join('\n');
    const additions = candidate.keys.map((key) => `${token} ${key.publicKey}`).join('\n');
    const next = `${filtered}${filtered && !filtered.endsWith('\n') ? '\n' : ''}${additions}\n`;
    fs.writeFileSync(this.knownHostsPath, next, { mode: 0o600 });
  }

  detectChange(stderr: string): boolean {
    return /REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(stderr);
  }

  private async fingerprint(knownHostsLine: string): Promise<string> {
    const tmp = `${this.knownHostsPath}.${process.pid}.scan`;
    fs.writeFileSync(tmp, `${knownHostsLine}\n`, { mode: 0o600 });
    try {
      const result = await run(this.sshKeygenPath, ['-lf', tmp, '-E', 'sha256']);
      const match = result.stdout.match(/SHA256:[A-Za-z0-9+/=]+/);
      return match?.[0] ?? result.stdout.trim();
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
}

export function resolveSiblingBinary(sshPath: string, name: string): string {
  if (path.isAbsolute(sshPath)) {
    const sibling = path.join(path.dirname(sshPath), process.platform === 'win32' ? `${name}.exe` : name);
    if (fs.existsSync(sibling)) return sibling;
  }
  return process.platform === 'win32' ? `${name}.exe` : name;
}
