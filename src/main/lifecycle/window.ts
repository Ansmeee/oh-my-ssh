import path from 'node:path';
import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';

let tray: Tray | null = null;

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

export function updateTrayStatus(title: string): void {
  if (!tray || tray.isDestroyed()) return;
  tray.setTitle(title);
  tray.setToolTip(title);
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
  if (tray && !tray.isDestroyed()) return tray;

  const icon = nativeImage.createFromPath(resolveAppIconPath()).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setTitle('Oh-My-SSH · 无运行隧道');
  tray.setToolTip('Oh-My-SSH');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示主窗口',
        click: () => openWindow(),
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit(),
      },
    ]),
  );
  tray.on('click', () => openWindow());
  return tray;
}

export function destroyTray(): void {
  if (!tray || tray.isDestroyed()) {
    tray = null;
    return;
  }
  tray.destroy();
  tray = null;
}
