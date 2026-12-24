import { defineStore } from 'pinia';
import type {
  AppSettings,
  HostConfig,
  SshEnvironment,
  TunnelConfig,
  TunnelLogEvent,
  TunnelLogRecord,
  TunnelRuntime,
} from '../../shared/types';

function unwrap<T>(result: { success: boolean; data?: T; error?: { message: string; code: string; details?: unknown } }): T {
  if (!result.success || result.data === undefined) {
    const error = new Error(result.error?.message || '请求失败') as Error & { code?: string; details?: unknown };
    error.code = result.error?.code;
    error.details = result.error?.details;
    throw error;
  }
  return result.data;
}

export const useAppStore = defineStore('app', {
  state: () => ({
    hosts: [] as HostConfig[],
    tunnels: [] as TunnelConfig[],
    runtime: {} as Record<string, TunnelRuntime>,
    logs: [] as TunnelLogRecord[],
    liveLogs: [] as TunnelLogEvent[],
    settings: { sshPath: '', logLevel: 'info', logRetentionDays: 14 } as AppSettings,
    ssh: { available: false } as SshEnvironment,
    ready: false,
  }),
  getters: {
    runningCount: (state) => Object.values(state.runtime).filter((item) => item.status === 'running').length,
    startingCount: (state) => Object.values(state.runtime).filter((item) => item.status === 'starting').length,
    failedCount: (state) => Object.values(state.runtime).filter((item) => item.status === 'failed').length,
  },
  actions: {
    async bootstrap() {
      this.ssh = unwrap(await window.desktop.ssh.detect());
      this.hosts = unwrap(await window.desktop.host.list());
      this.tunnels = unwrap(await window.desktop.tunnel.list());
      const runtime = unwrap(await window.desktop.tunnel.runtime());
      this.runtime = Object.fromEntries(runtime.map((item) => [item.tunnelId, item]));
      this.logs = unwrap(await window.desktop.log.list({ limit: 50 }));
      this.settings = unwrap(await window.desktop.settings.get());
      window.desktop.tunnel.onStatusChanged((event) => {
        this.runtime[event.tunnelId] = event.runtime;
      });
      window.desktop.tunnel.onLog((event) => {
        this.liveLogs.unshift(event);
        this.liveLogs = this.liveLogs.slice(0, 500);
      });
      window.desktop.onSshEnvironmentChanged((event) => {
        this.ssh = event;
      });
      this.ready = true;
    },
    hostName(id: string) {
      return this.hosts.find((item) => item.id === id)?.name ?? id;
    },
  },
});

export { unwrap };
