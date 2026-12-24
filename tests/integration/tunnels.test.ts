import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '../../src/main/errors';
import { createTestEngine, type TestEngine } from '../helpers/engine';
import { listenEcho, socks5Connect, startTestSshd, tcpRequest, type TestSshd } from '../helpers/sshd';

const hasSshd = Boolean(process.platform === 'linux');

describe.skipIf(!hasSshd)('OpenSSH integration', () => {
  let sshd: TestSshd;
  let engine: TestEngine;
  let hostId: string;
  let echo: { port: number; close: () => Promise<void> };

  beforeAll(async () => {
    sshd = await startTestSshd();
    engine = createTestEngine();
    echo = await listenEcho();
    const host = await engine.hosts.create({
      name: 'local-sshd',
      host: '127.0.0.1',
      port: sshd.port,
      username: sshd.username,
      authType: 'private_key',
      privateKeyPath: sshd.privateKeyPath,
    });
    hostId = host.id;
    await engine.hostKeys.confirm(host);
  });

  afterAll(async () => {
    await engine?.close();
    await echo?.close();
    await sshd?.stop();
  });

  it('T01 starts a local tunnel and forwards traffic', async () => {
    const localPort = 18000 + Math.floor(Math.random() * 1000);
    const tunnel = engine.tunnels.create({
      hostId,
      name: 'local-ok',
      type: 'local',
      localHost: '127.0.0.1',
      localPort,
      remoteHost: '127.0.0.1',
      remotePort: echo.port,
      autoReconnect: false,
      enabled: true,
    });
    await engine.tunnels.start(tunnel.id);
    expect(engine.tunnels.status(tunnel.id)).toBe('running');
    await expect(tcpRequest(localPort, 'ping-local')).resolves.toBe('ping-local');
    await engine.tunnels.stop(tunnel.id);
    expect(engine.tunnels.status(tunnel.id)).toBe('stopped');
  });

  it('starts remote and dynamic tunnels', async () => {
    const remoteListen = 19000 + Math.floor(Math.random() * 1000);
    const remote = engine.tunnels.create({
      hostId,
      name: 'remote-ok',
      type: 'remote',
      localHost: '127.0.0.1',
      localPort: echo.port,
      remoteHost: '127.0.0.1',
      remotePort: remoteListen,
      autoReconnect: false,
      enabled: true,
    });
    await engine.tunnels.start(remote.id);
    expect(engine.tunnels.status(remote.id)).toBe('running');
    await expect(tcpRequest(remoteListen, 'ping-remote')).resolves.toBe('ping-remote');
    await engine.tunnels.stop(remote.id);

    const socksPort = 20000 + Math.floor(Math.random() * 1000);
    const dynamic = engine.tunnels.create({
      hostId,
      name: 'dyn-ok',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: socksPort,
      autoReconnect: false,
      enabled: true,
    });
    await engine.tunnels.start(dynamic.id);
    expect(engine.tunnels.status(dynamic.id)).toBe('running');
    await expect(socks5Connect(socksPort, echo.port, 'ping-socks')).resolves.toBe('ping-socks');
    await engine.tunnels.stop(dynamic.id);
  });

  it('T02 fails with a bad private key', async () => {
    const bad = await engine.hosts.create({
      name: 'bad-key',
      host: '127.0.0.1',
      port: sshd.port,
      username: sshd.username,
      authType: 'private_key',
      privateKeyPath: sshd.badKeyPath,
    });
    await engine.hostKeys.confirm(bad);
    const tunnel = engine.tunnels.create({
      hostId: bad.id,
      name: 'bad-auth',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 21080,
      autoReconnect: false,
      enabled: true,
    });
    await expect(engine.tunnels.start(tunnel.id)).rejects.toBeInstanceOf(AppError);
    expect(engine.tunnels.status(tunnel.id)).toBe('failed');
  });

  it('T03 fails when SSH is unreachable', async () => {
    const host = await engine.hosts.create({
      name: 'down',
      host: '127.0.0.1',
      port: 1,
      username: sshd.username,
      authType: 'private_key',
      privateKeyPath: sshd.privateKeyPath,
    });
    engine.hostKeys.getKnownHostsPath();
    const tunnel = engine.tunnels.create({
      hostId: host.id,
      name: 'unreachable',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 21081,
      autoReconnect: false,
      enabled: true,
    });
    await expect(engine.tunnels.start(tunnel.id)).rejects.toBeTruthy();
    expect(engine.tunnels.status(tunnel.id)).not.toBe('running');
  });

  it('T04 reports local port conflicts', async () => {
    const occupied = await listenEcho();
    const tunnel = engine.tunnels.create({
      hostId,
      name: 'conflict',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: occupied.port,
      autoReconnect: false,
      enabled: true,
    });
    await expect(engine.tunnels.start(tunnel.id)).rejects.toMatchObject({ code: 'PORT_IN_USE' });
    await occupied.close();
  });

  it('T05 keeps tunnel running when target is down', async () => {
    const localPort = 22000 + Math.floor(Math.random() * 500);
    const tunnel = engine.tunnels.create({
      hostId,
      name: 'target-down',
      type: 'local',
      localHost: '127.0.0.1',
      localPort,
      remoteHost: '127.0.0.1',
      remotePort: 1,
      autoReconnect: false,
      enabled: true,
    });
    await engine.tunnels.start(tunnel.id);
    expect(engine.tunnels.status(tunnel.id)).toBe('running');
    await engine.tunnels.stop(tunnel.id);
  });

  it('T08 rejects duplicate start and T12 refuses delete while running', async () => {
    const localPort = 23000 + Math.floor(Math.random() * 500);
    const tunnel = engine.tunnels.create({
      hostId,
      name: 'dup',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort,
      autoReconnect: false,
      enabled: true,
    });
    await engine.tunnels.start(tunnel.id);
    await expect(engine.tunnels.start(tunnel.id)).rejects.toMatchObject({ code: 'DUPLICATE_START' });
    await expect(engine.tunnels.delete(tunnel.id)).rejects.toMatchObject({ code: 'TUNNEL_RUNNING' });
    await engine.tunnels.stop(tunnel.id);
    await engine.tunnels.delete(tunnel.id);
  });

  it('T11 runs tunnels in parallel', async () => {
    const a = engine.tunnels.create({
      hostId,
      name: 'p1',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 24001,
      autoReconnect: false,
      enabled: true,
    });
    const b = engine.tunnels.create({
      hostId,
      name: 'p2',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 24002,
      autoReconnect: false,
      enabled: true,
    });
    await Promise.all([engine.tunnels.start(a.id), engine.tunnels.start(b.id)]);
    expect(engine.tunnels.status(a.id)).toBe('running');
    expect(engine.tunnels.status(b.id)).toBe('running');
    await engine.tunnels.stopAll();
    expect(engine.processes.list()).toHaveLength(0);
  });

  it('T10 blocks when host key changes', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { spawnSync } = await import('node:child_process');
    const otherKey = path.join(sshd.dir, 'other_host_key');
    spawnSync('ssh-keygen', ['-t', 'ed25519', '-f', otherKey, '-N', '', '-q']);
    const pub = fs.readFileSync(`${otherKey}.pub`, 'utf8').trim().split(/\s+/);
    fs.writeFileSync(engine.hostKeys.getKnownHostsPath(), `[127.0.0.1]:${sshd.port} ${pub[0]} ${pub[1]}\n`);
    const tunnel = engine.tunnels.create({
      hostId,
      name: 'hostkey-changed',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 25001,
      autoReconnect: false,
      enabled: true,
    });
    await expect(engine.tunnels.start(tunnel.id)).rejects.toBeTruthy();
    expect(['failed', 'stopped']).toContain(engine.tunnels.status(tunnel.id));
    const host = engine.hosts.get(hostId);
    await engine.hostKeys.confirm(host);
  });
});

void net;
