import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, closeDatabase, type DatabaseHandle } from '../../src/main/database/client';
import {
  HostRepository,
  InstanceRepository,
  LogRepository,
  SettingsRepository,
  TunnelRepository,
} from '../../src/main/database/repositories';
import { ProcessManager } from '../../src/main/engine/process/process-manager';
import { SshBinaryResolver } from '../../src/main/engine/ssh/binary-resolver';
import { HostKeyService } from '../../src/main/engine/ssh/host-key';
import { MemoryCredentialStore } from '../../src/main/security/credential-store';
import { HostService } from '../../src/main/services/host-service';
import { LogService } from '../../src/main/services/log-service';
import { RollingLogWriter } from '../../src/main/services/rolling-log';
import { TunnelService } from '../../src/main/services/tunnel-service';

export interface TestEngine {
  dir: string;
  db: DatabaseHandle;
  hosts: HostService;
  tunnels: TunnelService;
  hostKeys: HostKeyService;
  processes: ProcessManager;
  close: () => Promise<void>;
}

export function createTestEngine(): TestEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stm-engine-'));
  const db = openDatabase(path.join(dir, 'app.db'));
  const hostRepo = new HostRepository(db.db);
  const tunnelRepo = new TunnelRepository(db.db);
  const instanceRepo = new InstanceRepository(db.db);
  const logRepo = new LogRepository(db.db);
  new SettingsRepository(db.db).update({});
  const processes = new ProcessManager();
  const resolver = new SshBinaryResolver();
  const hostKeys = new HostKeyService(path.join(dir, 'known_hosts'), 'ssh-keyscan', 'ssh-keygen');
  const logs = new LogService(logRepo, new RollingLogWriter(path.join(dir, 'logs')), () => undefined);
  const tunnelRef: { current?: TunnelService } = {};
  const hosts = new HostService(hostRepo, tunnelRepo, new MemoryCredentialStore(), () => {
    if (!tunnelRef.current) throw new Error('TunnelService 尚未初始化');
    return tunnelRef.current;
  });
  const tunnels = new TunnelService(
    tunnelRepo,
    hostRepo,
    instanceRepo,
    processes,
    resolver,
    hostKeys,
    new MemoryCredentialStore(),
    logs,
    path.join(dir, 'ssh'),
  );
  tunnelRef.current = tunnels;
  return {
    dir,
    db,
    hosts,
    tunnels,
    hostKeys,
    processes,
    close: async () => {
      await tunnels.stopAll();
      closeDatabase(db);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
