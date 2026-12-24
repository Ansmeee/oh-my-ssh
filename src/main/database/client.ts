import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4 } from './ddl';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  sqlite: Database.Database;
  db: AppDatabase;
  filePath: string;
}

export function applyPragmas(sqlite: Database.Database): void {
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('busy_timeout = 5000');
}

function appliedVersion(sqlite: Database.Database, version: number): boolean {
  const row = sqlite
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get(version) as { version: number } | undefined;
  return Boolean(row);
}

function markApplied(sqlite: Database.Database, version: number): void {
  sqlite.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, Date.now());
}

export function runMigrations(sqlite: Database.Database): void {
  applyPragmas(sqlite);
  sqlite.exec(MIGRATION_V1);
  if (!appliedVersion(sqlite, 1)) {
    markApplied(sqlite, 1);
  }
  if (!appliedVersion(sqlite, 2)) {
    sqlite.exec(MIGRATION_V2);
    markApplied(sqlite, 2);
  }
  if (!appliedVersion(sqlite, 3)) {
    sqlite.exec(MIGRATION_V3);
    markApplied(sqlite, 3);
  }
  if (!appliedVersion(sqlite, 4)) {
    const columns = sqlite.prepare(`PRAGMA table_info(ssh_hosts)`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'secret')) {
      sqlite.exec(MIGRATION_V4);
    }
    markApplied(sqlite, 4);
  }
}

export function recoverRuntimeState(sqlite: Database.Database, now = Date.now()): void {
  sqlite
    .prepare(
      `UPDATE tunnel_instances
       SET status = 'stopped',
           pid = NULL,
           stopped_at = COALESCE(stopped_at, ?),
           updated_at = ?
       WHERE status IN ('starting', 'running', 'stopping')`,
    )
    .run(now, now);
}

export function openDatabase(filePath: string): DatabaseHandle {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Best-effort on platforms that ignore POSIX modes.
  }
  runMigrations(sqlite);
  recoverRuntimeState(sqlite);
  const db = drizzle(sqlite, { schema });
  return { sqlite, db, filePath };
}

export function closeDatabase(handle: DatabaseHandle): void {
  handle.sqlite.close();
}
