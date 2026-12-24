import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const sshHosts = sqliteTable('ssh_hosts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  host: text('host').notNull(),
  port: integer('port').notNull().default(22),
  username: text('username').notNull(),
  authType: text('auth_type').notNull(),
  privateKeyPath: text('private_key_path'),
  credentialRef: text('credential_ref'),
  secret: text('secret'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const sshTunnels = sqliteTable('ssh_tunnels', {
  id: text('id').primaryKey(),
  hostId: text('host_id').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  localHost: text('local_host').notNull().default('127.0.0.1'),
  localPort: integer('local_port').notNull(),
  remoteHost: text('remote_host'),
  remotePort: integer('remote_port'),
  autoReconnect: integer('auto_reconnect').notNull().default(0),
  enabled: integer('enabled').notNull().default(1),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const tunnelInstances = sqliteTable('tunnel_instances', {
  id: text('id').primaryKey(),
  tunnelId: text('tunnel_id').notNull(),
  status: text('status').notNull(),
  pid: integer('pid'),
  startedAt: integer('started_at'),
  stoppedAt: integer('stopped_at'),
  exitCode: integer('exit_code'),
  errorMessage: text('error_message'),
  reconnectCount: integer('reconnect_count').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const tunnelLogs = sqliteTable('tunnel_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  instanceId: text('instance_id').notNull(),
  level: text('level').notNull(),
  eventType: text('event_type').notNull(),
  message: text('message').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});
