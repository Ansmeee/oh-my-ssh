import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, session } from 'electron';
import log from 'electron-log/main';
import { closeDatabase, openDatabase } from './database/client';
import {
  HostRepository,
  InstanceRepository,
  LogRepository,
  SettingsRepository,
  TunnelRepository,
} from './database/repositories';
import { ProcessManager } from './engine/process/process-manager';
import { SshBinaryResolver } from './engine/ssh/binary-resolver';
import { HostKeyService, resolveSiblingBinary } from './engine/ssh/host-key';
import { registerIpc } from './ipc/register';
import { registerShutdown } from './lifecycle/shutdown';
import { sampleProcessTraffic, TrafficRateTracker } from './engine/traffic';
import type { TrayTunnelSummary } from './lifecycle/tray-status';
import {
  bindWindowChrome,
  destroyTray,
  installAppMenu,
  installTray,
  resolveAppIconPath,
  showMainWindow,
  updateTrayStatus,
} from './lifecycle/window';
import { importLegacyKeychainSecrets } from './security/legacy-keychain-import';
import { HostService } from './services/host-service';
import { LogService } from './services/log-service';
import { RollingLogWriter } from './services/rolling-log';
import { SshService } from './services/ssh-service';
import { TunnelService } from './services/tunnel-service';
import { IpcChannels } from '../shared/constants/ipc';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.setName('Oh-My-SSH');
app.setPath('userData', path.join(app.getPath('appData'), 'oh-my-ssh'));

let mainWindow: BrowserWindow | null = null;
let tunnelServiceRef: TunnelService | null = null;
let trayTimer: NodeJS.Timeout | null = null;
let trayRefreshInFlight = false;
const trafficRates = new TrafficRateTracker();

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1080,
    height: 700,
    minWidth: 1080,
    minHeight: 700,
    maxWidth: 1080,
    maxHeight: 700,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    center: true,
    title: 'Oh-My-SSH',
    icon: resolveAppIconPath(),
    autoHideMenuBar: true,
    minimizable: true,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  bindWindowChrome(window);
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    const allowed = url.startsWith('file://') || url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:');
    if (!allowed) event.preventDefault();
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
  return window;
}

async function bootstrap(): Promise<void> {
  const userData = app.getPath('userData');
  log.initialize();
  log.transports.file.resolvePathFn = () => path.join(userData, 'logs', 'app.log');
  log.info('Oh-My-SSH starting');

  const db = openDatabase(path.join(userData, 'ssh-tunnel-manager.db'));
  const hostRepo = new HostRepository(db.db);
  importLegacyKeychainSecrets(hostRepo);
  const tunnelRepo = new TunnelRepository(db.db);
  const instanceRepo = new InstanceRepository(db.db);
  const logRepo = new LogRepository(db.db);
  const settingsRepo = new SettingsRepository(db.db);
  settingsRepo.update({});

  const settings = settingsRepo.get();
  logRepo.purgeOlderThan(Date.now() - settings.logRetentionDays * 24 * 60 * 60 * 1000);

  const resolver = new SshBinaryResolver(() => settingsRepo.get().sshPath || undefined);
  const sshInfo = await resolver.detect();
  const sshPath = sshInfo.path || (process.platform === 'win32' ? 'ssh.exe' : 'ssh');
  const hostKeys = new HostKeyService(
    path.join(userData, 'ssh', 'known_hosts'),
    resolveSiblingBinary(sshPath, 'ssh-keyscan'),
    resolveSiblingBinary(sshPath, 'ssh-keygen'),
  );

  const processes = new ProcessManager();
  const rolling = new RollingLogWriter(path.join(userData, 'logs', 'ssh'));
  const logs = new LogService(logRepo, rolling, (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcChannels.tunnelLog, event);
    }
  });

  const tunnelRef: { current?: TunnelService } = {};
  const hostService = new HostService(hostRepo, tunnelRepo, () => {
    if (!tunnelRef.current) throw new Error('TunnelService 尚未初始化');
    return tunnelRef.current;
  });
  const tunnelService = new TunnelService(
    tunnelRepo,
    hostRepo,
    instanceRepo,
    processes,
    resolver,
    hostKeys,
    logs,
    path.join(userData, 'ssh'),
  );
  tunnelRef.current = tunnelService;
  const sshService = new SshService(resolver, hostRepo, hostKeys, tunnelService);

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws://localhost:* http://localhost:*",
        ],
      },
    });
  });

  tunnelServiceRef = tunnelService;
  mainWindow = createWindow();
  registerIpc(() => mainWindow, {
    hosts: hostService,
    tunnels: tunnelService,
    logs,
    ssh: sshService,
    settings: settingsRepo,
    onSettingsChanged: async () => {
      const env = await resolver.detect();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IpcChannels.sshEnvironmentChanged, env);
      }
    },
  });
  startTrayStatusLoop();

  registerShutdown({
    tunnels: tunnelService,
    processes,
    onClosed: () => {
      if (trayTimer) clearInterval(trayTimer);
      trayTimer = null;
      destroyTray();
      closeDatabase(db);
    },
  });
}

function ensureMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    showMainWindow(mainWindow);
    return;
  }
  if (!tunnelServiceRef) return;
  mainWindow = createWindow();
}

async function refreshTrayStatus(): Promise<void> {
  if (!tunnelServiceRef || trayRefreshInFlight) return;
  trayRefreshInFlight = true;
  try {
    await refreshTrayStatusLocked();
  } finally {
    trayRefreshInFlight = false;
  }
}

async function refreshTrayStatusLocked(): Promise<void> {
  if (!tunnelServiceRef) return;
  const tunnels = tunnelServiceRef.list();
  const runtimeById = new Map(tunnelServiceRef.runtimeList().map((item) => [item.tunnelId, item]));
  const runningPids = [...runtimeById.values()]
    .filter((item) => item.status === 'running')
    .map((item) => item.pid)
    .filter((pid): pid is number => Boolean(pid));
  const sample = await sampleProcessTraffic(runningPids);
  trafficRates.update(sample);
  const trayTunnels: TrayTunnelSummary[] = tunnels.map((tunnel) => {
    const runtime = runtimeById.get(tunnel.id);
    const rate = runtime?.pid ? trafficRates.rateOf(runtime.pid) : undefined;
    return {
      name: tunnel.name,
      status: runtime?.status ?? 'stopped',
      startedAt: runtime?.startedAt,
      uploadBytesPerSec: rate?.uploadBytesPerSec,
      downloadBytesPerSec: rate?.downloadBytesPerSec,
    };
  });
  updateTrayStatus({
    tunnels: trayTunnels,
    uploadBytesPerSec: trafficRates.uploadBytesPerSec,
    downloadBytesPerSec: trafficRates.downloadBytesPerSec,
  });
}

function startTrayStatusLoop(): void {
  if (trayTimer) return;
  void refreshTrayStatus();
  trayTimer = setInterval(() => {
    void refreshTrayStatus();
  }, 1000);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    ensureMainWindow();
  });

  app.whenReady().then(() => {
    installAppMenu(() => ensureMainWindow());
    installTray(() => ensureMainWindow());
    void bootstrap();
  });

  app.on('activate', () => {
    ensureMainWindow();
  });

  app.on('window-all-closed', () => {
    // Keep tunnels and the tray summary alive after the main window closes.
  });
}
