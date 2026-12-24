import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase } from '../../src/main/database/client';
import { HostRepository, InstanceRepository, LogRepository, TunnelRepository } from '../../src/main/database/repositories';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stm-db-'));
  dirs.push(dir);
  return openDatabase(path.join(dir, 'app.db'));
}

describe('database', () => {
  it('runs migrations, enables WAL and foreign keys', () => {
    const handle = tempDb();
    expect(handle.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(String(handle.sqlite.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
    const tables = handle.sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>;
    expect(tables.map((item) => item.name)).toEqual(
      expect.arrayContaining(['ssh_hosts', 'ssh_tunnels', 'tunnel_instances', 'tunnel_logs', 'settings', 'schema_migrations']),
    );
    closeDatabase(handle);
  });

  it('cascades host deletion to tunnels, instances and logs', () => {
    const handle = tempDb();
    const hosts = new HostRepository(handle.db);
    const tunnels = new TunnelRepository(handle.db);
    const instances = new InstanceRepository(handle.db);
    const logs = new LogRepository(handle.db);
    const now = Date.now();
    hosts.insert({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'h',
      host: '127.0.0.1',
      port: 22,
      username: 'u',
      authType: 'private_key',
      privateKeyPath: '/tmp/id_ed25519',
      createdAt: now,
      updatedAt: now,
    });
    tunnels.insert({
      id: '22222222-2222-4222-8222-222222222222',
      hostId: '11111111-1111-4111-8111-111111111111',
      name: 't',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 1080,
      autoReconnect: false,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });
    instances.insert({
      id: '33333333-3333-4333-8333-333333333333',
      tunnelId: '22222222-2222-4222-8222-222222222222',
      status: 'running',
      reconnectCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    logs.insert({
      instanceId: '33333333-3333-4333-8333-333333333333',
      level: 'info',
      eventType: 'start',
      message: 'started',
      createdAt: now,
    });
    hosts.delete('11111111-1111-4111-8111-111111111111');
    expect(tunnels.list()).toHaveLength(0);
    expect(instances.latestByTunnel('22222222-2222-4222-8222-222222222222')).toBeUndefined();
    expect(logs.list()).toHaveLength(0);
    closeDatabase(handle);
  });

  it('recovers leftover running instances after reopen', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stm-db-'));
    dirs.push(dir);
    const file = path.join(dir, 'app.db');
    const first = openDatabase(file);
    first.sqlite
      .prepare(
        `INSERT INTO ssh_hosts (id, name, host, port, username, auth_type, private_key_path, created_at, updated_at)
         VALUES ('11111111-1111-4111-8111-111111111111', 'h', '127.0.0.1', 22, 'u', 'private_key', '/tmp/id_ed25519', 1, 1)`,
      )
      .run();
    first.sqlite
      .prepare(
        `INSERT INTO ssh_tunnels (id, host_id, name, type, local_host, local_port, auto_reconnect, enabled, created_at, updated_at)
         VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 't', 'dynamic', '127.0.0.1', 1080, 0, 1, 1, 1)`,
      )
      .run();
    first.sqlite
      .prepare(
        `INSERT INTO tunnel_instances (id, tunnel_id, status, reconnect_count, created_at, updated_at)
         VALUES ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 'running', 0, 1, 1)`,
      )
      .run();
    closeDatabase(first);
    const second = openDatabase(file);
    const row = second.sqlite.prepare(`SELECT status FROM tunnel_instances`).get() as { status: string };
    expect(row.status).toBe('stopped');
    closeDatabase(second);
  });

  it('migrates legacy agent hosts to private key auth', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stm-db-'));
    dirs.push(dir);
    const file = path.join(dir, 'app.db');
    const legacy = new Database(file);
    legacy.exec(`
      CREATE TABLE ssh_hosts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL DEFAULT 22,
        username TEXT NOT NULL,
        auth_type TEXT NOT NULL CHECK(auth_type IN ('private_key', 'agent')),
        private_key_path TEXT,
        credential_ref TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
      INSERT INTO ssh_hosts (id, name, host, port, username, auth_type, created_at, updated_at)
      VALUES ('11111111-1111-4111-8111-111111111111', 'h', '127.0.0.1', 22, 'u', 'agent', 1, 1);
      INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1);
    `);
    legacy.close();

    const handle = openDatabase(file);
    const host = handle.sqlite
      .prepare(`SELECT auth_type, private_key_path FROM ssh_hosts WHERE id = ?`)
      .get('11111111-1111-4111-8111-111111111111') as { auth_type: string; private_key_path: string | null };
    expect(host.auth_type).toBe('private_key');
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO ssh_hosts (id, name, host, port, username, auth_type, created_at, updated_at)
           VALUES ('22222222-2222-4222-8222-222222222222', 'x', '127.0.0.1', 22, 'u', 'agent', 1, 1)`,
        )
        .run(),
    ).toThrow();
    handle.sqlite
      .prepare(
        `INSERT INTO ssh_hosts (id, name, host, port, username, auth_type, created_at, updated_at)
         VALUES ('33333333-3333-4333-8333-333333333333', 'pwd', '127.0.0.1', 22, 'u', 'password', 1, 1)`,
      )
      .run();
    closeDatabase(handle);
  });

  it('stores host secrets in sqlite and does not expose them on host records', () => {
    const handle = tempDb();
    const hosts = new HostRepository(handle.db);
    const now = Date.now();
    hosts.insert(
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'pwd',
        host: '127.0.0.1',
        port: 22,
        username: 'u',
        authType: 'password',
        createdAt: now,
        updatedAt: now,
      },
      'db-secret',
    );
    const listed = hosts.list()[0];
    expect(listed.hasSecret).toBe(true);
    expect(listed).not.toHaveProperty('secret');
    expect(hosts.getSecret(listed.id)).toBe('db-secret');
    hosts.setSecret(listed.id, null);
    expect(hosts.get(listed.id)?.hasSecret).toBe(false);
    closeDatabase(handle);
  });
});
