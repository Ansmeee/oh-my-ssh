import { app } from 'electron';
import type { ProcessManager } from '../engine/process/process-manager';
import type { TunnelService } from '../services/tunnel-service';

let shuttingDown = false;

export function isShuttingDown(): boolean {
  return shuttingDown;
}

export function registerShutdown(options: {
  tunnels: TunnelService;
  processes: ProcessManager;
  onClosed?: () => void;
}): void {
  const cleanup = async () => {
    await options.tunnels.stopAll();
    await options.processes.stopAll();
    options.onClosed?.();
  };

  app.on('before-quit', (event) => {
    if (shuttingDown) return;
    event.preventDefault();
    shuttingDown = true;
    const timer = setTimeout(() => {
      app.exit(0);
    }, 10000);
    void cleanup().finally(() => {
      clearTimeout(timer);
      app.exit(0);
    });
  });
}
