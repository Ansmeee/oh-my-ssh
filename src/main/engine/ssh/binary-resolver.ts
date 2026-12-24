import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../errors';
import { ErrorCodes } from '../../../shared/constants/errors';
import type { SshEnvironment } from '../../../shared/types';

export interface SshBinaryInfo {
  path: string;
  version: string;
  source: 'system' | 'user' | 'bundled';
}

function runCapture(executable: string, args: string[], timeoutMs = 5000): Promise<{ code: number | null; stdout: string; stderr: string }> {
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
      reject(new Error('SSH 版本检测超时'));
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

function candidatePaths(userPath?: string): Array<{ path: string; source: SshBinaryInfo['source'] }> {
  const items: Array<{ path: string; source: SshBinaryInfo['source'] }> = [];
  if (userPath && userPath.trim()) {
    items.push({ path: userPath.trim(), source: 'user' });
  }
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    items.push({ path: path.join(systemRoot, 'System32', 'OpenSSH', 'ssh.exe'), source: 'system' });
    items.push({ path: 'ssh.exe', source: 'system' });
  } else {
    items.push({ path: '/usr/bin/ssh', source: 'system' });
    items.push({ path: 'ssh', source: 'system' });
  }
  return items;
}

async function probe(binaryPath: string): Promise<string | null> {
  try {
    if (path.isAbsolute(binaryPath) && !fs.existsSync(binaryPath)) {
      return null;
    }
    const result = await runCapture(binaryPath, ['-V']);
    const text = `${result.stderr}\n${result.stdout}`.trim();
    if (!/openssh/i.test(text) && result.code !== 0 && result.code !== null) {
      return null;
    }
    return text.split('\n')[0] || 'OpenSSH';
  } catch {
    return null;
  }
}

export class SshBinaryResolver {
  constructor(private userPathProvider: () => string | undefined = () => undefined) {}

  async resolve(): Promise<SshBinaryInfo> {
    const userPath = this.userPathProvider();
    for (const candidate of candidatePaths(userPath)) {
      const version = await probe(candidate.path);
      if (version) {
        return { path: candidate.path, version, source: candidate.source };
      }
    }
    throw new AppError(
      ErrorCodes.SSH_NOT_FOUND,
      process.platform === 'win32'
        ? '未检测到 OpenSSH。请安装 Windows OpenSSH 客户端，或在设置中指定 ssh.exe 路径。'
        : '未检测到 OpenSSH。请安装 openssh-client，或在设置中指定 ssh 可执行文件路径。',
    );
  }

  async detect(): Promise<SshEnvironment> {
    try {
      const info = await this.resolve();
      return {
        available: true,
        path: info.path,
        version: info.version,
        source: info.source,
      };
    } catch (error) {
      return {
        available: false,
        error: error instanceof Error ? error.message : 'SSH 环境不可用',
      };
    }
  }
}
