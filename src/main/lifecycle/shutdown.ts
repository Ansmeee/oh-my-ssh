import { app } from 'electron';
import type { ProcessManager } from '../engine/process/process-manager';
import type { TunnelService } from '../services/tunnel-service';

export function registerShutdown(options: {
  tunnels: TunnelService;
  processes: ProcessManager;
  onClosed?: () => void;
}): void {
  let shuttingDown = false;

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

  app.on('window-all-closed', () => {
    app.quit();
  });
}
