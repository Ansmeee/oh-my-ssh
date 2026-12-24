import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface TestSshd {
  dir: string;
  port: number;
  username: string;
  privateKeyPath: string;
  badKeyPath: string;
  hostKeyPath: string;
  child: ChildProcess;
  stop: () => Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

function keygen(file: string, passphrase = ''): void {
  const result = spawnSync('ssh-keygen', ['-t', 'ed25519', '-f', file, '-N', passphrase, '-q'], {
    shell: false,
  });
  if (result.status !== 0) {
    throw new Error(`ssh-keygen failed: ${result.stderr.toString()}`);
  }
}

export async function startTestSshd(): Promise<TestSshd> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stm-sshd-'));
  const port = await freePort();
  const hostKeyPath = path.join(dir, 'ssh_host_ed25519_key');
  const privateKeyPath = path.join(dir, 'id_ed25519');
  const badKeyPath = path.join(dir, 'id_bad');
  const authorized = path.join(dir, 'authorized_keys');
  keygen(hostKeyPath);
  keygen(privateKeyPath);
  keygen(badKeyPath);
  fs.copyFileSync(`${privateKeyPath}.pub`, authorized);
  fs.chmodSync(privateKeyPath, 0o600);
  fs.chmodSync(hostKeyPath, 0o600);

  const configPath = path.join(dir, 'sshd_config');
  const pidFile = path.join(dir, 'sshd.pid');
  fs.writeFileSync(
    configPath,
    [
      `Port ${port}`,
      'ListenAddress 127.0.0.1',
      `HostKey ${hostKeyPath}`,
      `PidFile ${pidFile}`,
      `AuthorizedKeysFile ${authorized}`,
      'PasswordAuthentication no',
      'KbdInteractiveAuthentication no',
      'ChallengeResponseAuthentication no',
      'PubkeyAuthentication yes',
      'UsePAM no',
      'StrictModes no',
      'AllowTcpForwarding yes',
      'PermitListen 127.0.0.1:*',
      'GatewayPorts no',
      'X11Forwarding no',
      'PrintMotd no',
      'LoginGraceTime 20',
    ].join('\n'),
  );

  const child = spawn('/usr/sbin/sshd', ['-D', '-f', configPath, '-E', path.join(dir, 'sshd.log')], {
    shell: false,
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.end();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
    });
    if (ok) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return {
    dir,
    port,
    username: os.userInfo().username,
    privateKeyPath,
    badKeyPath,
    hostKeyPath,
    child,
    stop: async () => {
      child.kill('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (child.exitCode === null) child.kill('SIGKILL');
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function listenEcho(port = 0): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => socket.write(chunk));
    });
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('echo listen failed'));
        return;
      }
      resolve({
        port: address.port,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

export function tcpRequest(port: number, payload: string, host = '127.0.0.1'): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let data = '';
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('tcp timeout'));
    }, 3000);
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.length >= payload.length) {
        clearTimeout(timer);
        socket.end();
        resolve(data);
      }
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once('connect', () => socket.write(payload));
  });
}

export function socks5Connect(proxyPort: number, destPort: number, payload: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: proxyPort });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('socks timeout'));
    }, 4000);
    let stage: 'greeting' | 'connect' | 'data' = 'greeting';
    let data = '';
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.on('data', (chunk) => {
      if (stage === 'greeting') {
        socket.write(Buffer.from([0x05, 0x01, 0x00, 0x01, 127, 0, 0, 1, (destPort >> 8) & 0xff, destPort & 0xff]));
        stage = 'connect';
        return;
      }
      if (stage === 'connect') {
        socket.write(payload);
        stage = 'data';
        return;
      }
      data += chunk.toString('utf8');
      if (data.length >= payload.length) {
        clearTimeout(timer);
        socket.end();
        resolve(data);
      }
    });
    socket.once('connect', () => {
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });
  });
}
