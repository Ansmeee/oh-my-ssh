export const MIGRATION_V1 = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ssh_hosts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL,
    auth_type TEXT NOT NULL
      CHECK(auth_type IN ('private_key', 'password')),
    private_key_path TEXT,
    credential_ref TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK(port BETWEEN 1 AND 65535)
);

CREATE INDEX IF NOT EXISTS idx_ssh_hosts_name
ON ssh_hosts(name);

CREATE TABLE IF NOT EXISTS ssh_tunnels (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL
      CHECK(type IN ('local', 'remote', 'dynamic')),
    local_host TEXT NOT NULL DEFAULT '127.0.0.1',
    local_port INTEGER NOT NULL,
    remote_host TEXT,
    remote_port INTEGER,
    auto_reconnect INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(host_id) REFERENCES ssh_hosts(id) ON DELETE CASCADE,
    CHECK(local_port BETWEEN 1 AND 65535),
    CHECK(remote_port IS NULL OR remote_port BETWEEN 1 AND 65535)
);

CREATE INDEX IF NOT EXISTS idx_ssh_tunnels_host
ON ssh_tunnels(host_id);

CREATE INDEX IF NOT EXISTS idx_ssh_tunnels_enabled
ON ssh_tunnels(enabled);

CREATE TABLE IF NOT EXISTS tunnel_instances (
    id TEXT PRIMARY KEY,
    tunnel_id TEXT NOT NULL,
    status TEXT NOT NULL,
    pid INTEGER,
    started_at INTEGER,
    stopped_at INTEGER,
    exit_code INTEGER,
    error_message TEXT,
    reconnect_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(tunnel_id) REFERENCES ssh_tunnels(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tunnel_instances_tunnel
ON tunnel_instances(tunnel_id);

CREATE INDEX IF NOT EXISTS idx_tunnel_instances_status
ON tunnel_instances(status);

CREATE TABLE IF NOT EXISTS tunnel_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT NOT NULL,
    level TEXT NOT NULL
      CHECK(level IN ('debug', 'info', 'warn', 'error')),
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(instance_id) REFERENCES tunnel_instances(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tunnel_logs_instance_time
ON tunnel_logs(instance_id, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
);
`;

export const MIGRATION_V2 = `
PRAGMA foreign_keys = OFF;

UPDATE ssh_hosts
SET auth_type = 'private_key'
WHERE auth_type = 'agent';

CREATE TABLE ssh_hosts_v2 (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL,
    auth_type TEXT NOT NULL
      CHECK(auth_type IN ('private_key', 'password')),
    private_key_path TEXT,
    credential_ref TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK(port BETWEEN 1 AND 65535)
);

INSERT INTO ssh_hosts_v2 (
    id, name, host, port, username, auth_type, private_key_path, credential_ref, created_at, updated_at
)
SELECT
    id, name, host, port, username, auth_type, private_key_path, credential_ref, created_at, updated_at
FROM ssh_hosts;

DROP TABLE ssh_hosts;
ALTER TABLE ssh_hosts_v2 RENAME TO ssh_hosts;

CREATE INDEX IF NOT EXISTS idx_ssh_hosts_name
ON ssh_hosts(name);

PRAGMA foreign_keys = ON;
`;

export const MIGRATION_V3 = `
PRAGMA foreign_keys = OFF;

CREATE TABLE ssh_hosts_v3 (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL,
    auth_type TEXT NOT NULL
      CHECK(auth_type IN ('private_key', 'password')),
    private_key_path TEXT,
    credential_ref TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK(port BETWEEN 1 AND 65535)
);

INSERT INTO ssh_hosts_v3 (
    id, name, host, port, username, auth_type, private_key_path, credential_ref, created_at, updated_at
)
SELECT
    id, name, host, port, username, auth_type, private_key_path, credential_ref, created_at, updated_at
FROM ssh_hosts;

DROP TABLE ssh_hosts;
ALTER TABLE ssh_hosts_v3 RENAME TO ssh_hosts;

CREATE INDEX IF NOT EXISTS idx_ssh_hosts_name
ON ssh_hosts(name);

PRAGMA foreign_keys = ON;
`;

export const MIGRATION_V4 = `
ALTER TABLE ssh_hosts ADD COLUMN secret TEXT;
`;
