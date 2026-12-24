import net from 'node:net';
import type { TunnelType } from '../../../shared/types';

export function parseSshOutput(chunk: string): {
  authenticated: boolean;
  localListening: boolean;
  remoteReady: boolean;
  hostKeyChanged: boolean;
  hostKeyUnknown: boolean;
} {
  const text = chunk.toLowerCase();
  return {
    authenticated: /authenticated to /.test(text) || /authentication succeeded/.test(text),
    localListening: /local forwarding listening on/.test(text) || /entering interactive session/.test(text),
    remoteReady: /remote forward success/.test(text) || /remote connections from .* forwarded/.test(text),
    hostKeyChanged: /remote host identification has changed/.test(text),
    hostKeyUnknown: /host key verification failed/.test(text) || /no .* host key is known/.test(text),
  };
}

export function checkPortListening(host: string, port: number, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.end();
      resolve(true);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

export function checkPortFree(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ host, port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function waitForLocalListen(host: string, port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await checkPortListening(host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host, port)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

export function needsLocalListenCheck(type: TunnelType): boolean {
  return type === 'local' || type === 'dynamic';
}

export async function probeTarget(host: string, port: number, timeoutMs = 800): Promise<boolean> {
  return checkPortListening(host, port, timeoutMs);
}
