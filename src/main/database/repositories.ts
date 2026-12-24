import { and, desc, eq, like, sql } from 'drizzle-orm';
import type { AppDatabase } from './client';
import { settings, sshHosts, sshTunnels, tunnelInstances, tunnelLogs } from './schema';
import type {
  AppSettings,
  HostConfig,
  LogLevel,
  TunnelConfig,
  TunnelLogRecord,
  TunnelStatus,
} from '../../shared/types';

function toHost(row: typeof sshHosts.$inferSelect): HostConfig {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    authType: row.authType as HostConfig['authType'],
    privateKeyPath: row.privateKeyPath ?? undefined,
    hasSecret: Boolean(row.secret),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toTunnel(row: typeof sshTunnels.$inferSelect): TunnelConfig {
  return {
    id: row.id,
    hostId: row.hostId,
    name: row.name,
    type: row.type as TunnelConfig['type'],
    localHost: row.localHost,
    localPort: row.localPort,
    remoteHost: row.remoteHost ?? undefined,
    remotePort: row.remotePort ?? undefined,
    autoReconnect: Boolean(row.autoReconnect),
    enabled: Boolean(row.enabled),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class HostRepository {
  constructor(private readonly db: AppDatabase) {}

  list(): HostConfig[] {
    return this.db.select().from(sshHosts).orderBy(sshHosts.name).all().map(toHost);
  }

  get(id: string): HostConfig | undefined {
    const row = this.db.select().from(sshHosts).where(eq(sshHosts.id, id)).get();
    return row ? toHost(row) : undefined;
  }

  insert(host: HostConfig, secret?: string | null): HostConfig {
    this.db.insert(sshHosts).values({
      id: host.id,
      name: host.name,
      host: host.host,
      port: host.port,
      username: host.username,
      authType: host.authType,
      privateKeyPath: host.privateKeyPath ?? null,
      credentialRef: null,
      secret: secret ?? null,
      createdAt: host.createdAt,
      updatedAt: host.updatedAt,
    }).run();
    return { ...host, hasSecret: Boolean(secret) };
  }

  getSecret(id: string): string | null {
    const row = this.db.select({ secret: sshHosts.secret }).from(sshHosts).where(eq(sshHosts.id, id)).get();
    return row?.secret ?? null;
  }

  getCredentialRef(id: string): string | null {
    const row = this.db
      .select({ credentialRef: sshHosts.credentialRef })
      .from(sshHosts)
      .where(eq(sshHosts.id, id))
      .get();
    return row?.credentialRef ?? null;
  }

  setSecret(id: string, secret: string | null): void {
    this.db
      .update(sshHosts)
      .set({
        secret,
        credentialRef: null,
        updatedAt: Date.now(),
      })
      .where(eq(sshHosts.id, id))
      .run();
  }

  update(host: HostConfig): HostConfig {
    this.db
      .update(sshHosts)
      .set({
        name: host.name,
        host: host.host,
        port: host.port,
        username: host.username,
        authType: host.authType,
        privateKeyPath: host.privateKeyPath ?? null,
        updatedAt: host.updatedAt,
      })
      .where(eq(sshHosts.id, host.id))
      .run();
    return host;
  }

  delete(id: string): void {
    this.db.delete(sshHosts).where(eq(sshHosts.id, id)).run();
  }
}

export class TunnelRepository {
  constructor(private readonly db: AppDatabase) {}

  list(): TunnelConfig[] {
    return this.db.select().from(sshTunnels).orderBy(sshTunnels.name).all().map(toTunnel);
  }

  listByHost(hostId: string): TunnelConfig[] {
    return this.db.select().from(sshTunnels).where(eq(sshTunnels.hostId, hostId)).all().map(toTunnel);
  }

  get(id: string): TunnelConfig | undefined {
    const row = this.db.select().from(sshTunnels).where(eq(sshTunnels.id, id)).get();
    return row ? toTunnel(row) : undefined;
  }

  insert(tunnel: TunnelConfig): TunnelConfig {
    this.db.insert(sshTunnels).values({
      id: tunnel.id,
      hostId: tunnel.hostId,
      name: tunnel.name,
      type: tunnel.type,
      localHost: tunnel.localHost,
      localPort: tunnel.localPort,
      remoteHost: tunnel.remoteHost ?? null,
      remotePort: tunnel.remotePort ?? null,
      autoReconnect: tunnel.autoReconnect ? 1 : 0,
      enabled: tunnel.enabled ? 1 : 0,
      createdAt: tunnel.createdAt,
      updatedAt: tunnel.updatedAt,
    }).run();
    return tunnel;
  }

  update(tunnel: TunnelConfig): TunnelConfig {
    this.db
      .update(sshTunnels)
      .set({
        hostId: tunnel.hostId,
        name: tunnel.name,
        type: tunnel.type,
        localHost: tunnel.localHost,
        localPort: tunnel.localPort,
        remoteHost: tunnel.remoteHost ?? null,
        remotePort: tunnel.remotePort ?? null,
        autoReconnect: tunnel.autoReconnect ? 1 : 0,
        enabled: tunnel.enabled ? 1 : 0,
        updatedAt: tunnel.updatedAt,
      })
      .where(eq(sshTunnels.id, tunnel.id))
      .run();
    return tunnel;
  }

  delete(id: string): void {
    this.db.delete(sshTunnels).where(eq(sshTunnels.id, id)).run();
  }
}

export interface InstanceRecord {
  id: string;
  tunnelId: string;
  status: TunnelStatus;
  pid?: number;
  startedAt?: number;
  stoppedAt?: number;
  exitCode?: number;
  errorMessage?: string;
  reconnectCount: number;
  createdAt: number;
  updatedAt: number;
}

export class InstanceRepository {
  constructor(private readonly db: AppDatabase) {}

  insert(record: InstanceRecord): void {
    this.db.insert(tunnelInstances).values({
      id: record.id,
      tunnelId: record.tunnelId,
      status: record.status,
      pid: record.pid ?? null,
      startedAt: record.startedAt ?? null,
      stoppedAt: record.stoppedAt ?? null,
      exitCode: record.exitCode ?? null,
      errorMessage: record.errorMessage ?? null,
      reconnectCount: record.reconnectCount,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }).run();
  }

  update(record: Partial<InstanceRecord> & { id: string }): void {
    this.db
      .update(tunnelInstances)
      .set({
        status: record.status,
        pid: record.pid ?? null,
        startedAt: record.startedAt ?? null,
        stoppedAt: record.stoppedAt ?? null,
        exitCode: record.exitCode ?? null,
        errorMessage: record.errorMessage ?? null,
        reconnectCount: record.reconnectCount,
        updatedAt: record.updatedAt ?? Date.now(),
      })
      .where(eq(tunnelInstances.id, record.id))
      .run();
  }

  latestByTunnel(tunnelId: string): InstanceRecord | undefined {
    const row = this.db
      .select()
      .from(tunnelInstances)
      .where(eq(tunnelInstances.tunnelId, tunnelId))
      .orderBy(desc(tunnelInstances.createdAt))
      .get();
    if (!row) return undefined;
    return {
      id: row.id,
      tunnelId: row.tunnelId,
      status: row.status as TunnelStatus,
      pid: row.pid ?? undefined,
      startedAt: row.startedAt ?? undefined,
      stoppedAt: row.stoppedAt ?? undefined,
      exitCode: row.exitCode ?? undefined,
      errorMessage: row.errorMessage ?? undefined,
      reconnectCount: row.reconnectCount,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

export class LogRepository {
  constructor(private readonly db: AppDatabase) {}

  insert(entry: { instanceId: string; level: LogLevel; eventType: string; message: string; createdAt: number }): void {
    this.db.insert(tunnelLogs).values(entry).run();
  }

  list(query: { level?: LogLevel; keyword?: string; limit?: number } = {}): TunnelLogRecord[] {
    const limit = query.limit ?? 300;
    const rows = this.db
      .select({
        id: tunnelLogs.id,
        instanceId: tunnelLogs.instanceId,
        level: tunnelLogs.level,
        eventType: tunnelLogs.eventType,
        message: tunnelLogs.message,
        createdAt: tunnelLogs.createdAt,
        tunnelId: tunnelInstances.tunnelId,
        tunnelName: sshTunnels.name,
      })
      .from(tunnelLogs)
      .leftJoin(tunnelInstances, eq(tunnelLogs.instanceId, tunnelInstances.id))
      .leftJoin(sshTunnels, eq(tunnelInstances.tunnelId, sshTunnels.id))
      .where(
        and(
          query.level ? eq(tunnelLogs.level, query.level) : undefined,
          query.keyword ? like(tunnelLogs.message, `%${query.keyword}%`) : undefined,
        ),
      )
      .orderBy(desc(tunnelLogs.createdAt))
      .limit(limit)
      .all();

    return rows.map((row) => ({
      id: row.id,
      instanceId: row.instanceId,
      tunnelId: row.tunnelId ?? undefined,
      tunnelName: row.tunnelName ?? undefined,
      level: row.level as LogLevel,
      eventType: row.eventType,
      message: row.message,
      createdAt: row.createdAt,
    }));
  }

  clear(): void {
    this.db.delete(tunnelLogs).run();
  }

  purgeOlderThan(cutoff: number): void {
    this.db.delete(tunnelLogs).where(sql`${tunnelLogs.createdAt} < ${cutoff}`).run();
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  sshPath: '',
  logLevel: 'info',
  logRetentionDays: 14,
};

export class SettingsRepository {
  constructor(private readonly db: AppDatabase) {}

  get(): AppSettings {
    const rows = this.db.select().from(settings).all();
    const map = new Map(rows.map((row) => [row.key, row.value]));
    return {
      sshPath: map.get('sshPath') ?? DEFAULT_SETTINGS.sshPath,
      logLevel: (map.get('logLevel') as LogLevel) ?? DEFAULT_SETTINGS.logLevel,
      logRetentionDays: Number(map.get('logRetentionDays') ?? DEFAULT_SETTINGS.logRetentionDays),
    };
  }

  update(partial: Partial<AppSettings>): AppSettings {
    const current = { ...this.get(), ...partial };
    const now = Date.now();
    const entries: Array<[string, string]> = [
      ['sshPath', current.sshPath],
      ['logLevel', current.logLevel],
      ['logRetentionDays', String(current.logRetentionDays)],
    ];
    for (const [key, value] of entries) {
      this.db
        .insert(settings)
        .values({ key, value, updatedAt: now })
        .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } })
        .run();
    }
    return current;
  }
}
