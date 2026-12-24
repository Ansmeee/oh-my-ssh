import path from 'node:path';
import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
import {
  formatTraySummaryLabel,
  formatTrayTitle,
  formatTrayTunnelLabel,
  type TrayTunnelSummary,
} from './tray-status';

let tray: Tray | null = null;
let openMainWindow: () => void = () => undefined;
let lastMenuKey = '';

export function resolveAppIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icons', 'icon.png');
  }
  return path.join(app.getAppPath(), 'resources', 'icons', 'icon.png');
}

export function showMainWindow(window: BrowserWindow | null): void {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function bindWindowChrome(window: BrowserWindow): void {
  window.setMinimizable(true);
  window.setSkipTaskbar(false);
}

export function updateTrayStatus(options: {
  tunnels: TrayTunnelSummary[];
  uploadBytesPerSec: number;
  downloadBytesPerSec: number;
  now?: number;
}): void {
  if (!tray || tray.isDestroyed()) return;
  const now = options.now ?? Date.now();
  const runningCount = options.tunnels.filter((item) => item.status === 'running').length;
  const title = formatTrayTitle(runningCount);
  const labels = options.tunnels.map((item) => formatTrayTunnelLabel(item, now));
  const summary = runningCount > 0 ? formatTraySummaryLabel(options.uploadBytesPerSec, options.downloadBytesPerSec) : '';
  const menuKey = [title, ...labels, summary].join('\n');

  tray.setTitle(title);
  tray.setToolTip(title);
  if (menuKey === lastMenuKey) return;
  lastMenuKey = menuKey;

  const tunnelItems: Electron.MenuItemConstructorOptions[] =
    options.tunnels.length === 0
      ? [{ label: '暂无隧道', enabled: false }]
      : options.tunnels.map((item, index) => ({
          label: labels[index],
          click: () => openMainWindow(),
        }));

  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示主窗口',
        click: () => openMainWindow(),
      },
      { type: 'separator' },
      ...tunnelItems,
      ...(summary
        ? ([{ type: 'separator' }, { label: summary, enabled: false }] as Electron.MenuItemConstructorOptions[])
        : []),
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit(),
      },
    ]),
  );
}

export function installAppMenu(openWindow: () => void): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    {
      label: '窗口',
      submenu: [
        {
          label: '显示主窗口',
          click: () => openWindow(),
        },
        { role: 'minimize' },
        { type: 'separator' },
        isMac ? { role: 'close' } : { label: '退出', click: () => app.quit() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

export function installTray(openWindow: () => void): Tray {
  openMainWindow = openWindow;
  if (tray && !tray.isDestroyed()) return tray;

  const icon = nativeImage.createFromPath(resolveAppIconPath()).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  lastMenuKey = '';
  updateTrayStatus({ tunnels: [], uploadBytesPerSec: 0, downloadBytesPerSec: 0 });
  if (process.platform !== 'darwin') {
    tray.on('click', () => {
      if (tray && !tray.isDestroyed()) tray.popUpContextMenu();
    });
  }
  return tray;
}

export function destroyTray(): void {
  lastMenuKey = '';
  if (!tray || tray.isDestroyed()) {
    tray = null;
    return;
  }
  tray.destroy();
  tray = null;
}
