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

export function bindMinimizeToTaskbar(window: BrowserWindow, isQuitting: () => boolean): void {
  window.setMinimizable(true);
  window.setSkipTaskbar(false);
  window.on('close', (event) => {
    if (isQuitting()) return;
    event.preventDefault();
    window.minimize();
  });
}

export function installAppMenu(getWindow: () => BrowserWindow | null): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    {
      label: '窗口',
      submenu: [
        {
          label: '显示主窗口',
          click: () => showMainWindow(getWindow()),
        },
        { role: 'minimize' },
        { type: 'separator' },
        isMac ? { role: 'close' } : { label: '退出', click: () => app.quit() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

export function installTray(getWindow: () => BrowserWindow | null): Tray {
  if (tray && !tray.isDestroyed()) return tray;

  const icon = nativeImage.createFromPath(resolveAppIconPath()).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('Oh-My-SSH');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示主窗口',
        click: () => showMainWindow(getWindow()),
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit(),
      },
    ]),
  );
  tray.on('click', () => showMainWindow(getWindow()));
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
