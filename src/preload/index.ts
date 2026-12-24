import { contextBridge, ipcRenderer } from 'electron';
import { IpcChannels } from '../shared/constants/ipc';
import type {
  AppSettings,
  DesktopApi,
  HostCreateInput,
  HostKeyCandidate,
  LogLevel,
  SshEnvironment,
  TunnelCreateInput,
  TunnelLogEvent,
  TunnelProcessExitEvent,
  TunnelStatusEvent,
} from '../shared/types';

function subscribe<T>(channel: string, callback: (data: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, data: T) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: DesktopApi = {
  ssh: {
    detect: () => ipcRenderer.invoke(IpcChannels.sshDetect),
    testConnection: (hostId: string) => ipcRenderer.invoke(IpcChannels.sshTestConnection, hostId),
    inspectHostKey: (hostId: string) => ipcRenderer.invoke(IpcChannels.sshInspectHostKey, hostId),
    confirmHostKey: (hostId: string) => ipcRenderer.invoke(IpcChannels.sshConfirmHostKey, { hostId }),
  },
  host: {
    list: () => ipcRenderer.invoke(IpcChannels.hostList),
    create: (input: HostCreateInput) => ipcRenderer.invoke(IpcChannels.hostCreate, input),
    update: (id: string, input: Partial<HostCreateInput>) => ipcRenderer.invoke(IpcChannels.hostUpdate, id, input),
    delete: (id: string) => ipcRenderer.invoke(IpcChannels.hostDelete, id),
  },
  tunnel: {
    list: () => ipcRenderer.invoke(IpcChannels.tunnelList),
    create: (input: TunnelCreateInput) => ipcRenderer.invoke(IpcChannels.tunnelCreate, input),
    update: (id: string, input: Partial<TunnelCreateInput>) => ipcRenderer.invoke(IpcChannels.tunnelUpdate, id, input),
    delete: (id: string) => ipcRenderer.invoke(IpcChannels.tunnelDelete, id),
    start: (id: string) => ipcRenderer.invoke(IpcChannels.tunnelStart, id),
    stop: (id: string) => ipcRenderer.invoke(IpcChannels.tunnelStop, id),
    restart: (id: string) => ipcRenderer.invoke(IpcChannels.tunnelRestart, id),
    status: (id: string) => ipcRenderer.invoke(IpcChannels.tunnelStatus, id),
    runtime: () => ipcRenderer.invoke(IpcChannels.tunnelRuntime),
    onStatusChanged: (callback: (event: TunnelStatusEvent) => void) =>
      subscribe(IpcChannels.tunnelStatusChanged, callback),
    onLog: (callback: (event: TunnelLogEvent) => void) => subscribe(IpcChannels.tunnelLog, callback),
    onProcessExit: (callback: (event: TunnelProcessExitEvent) => void) =>
      subscribe(IpcChannels.tunnelProcessExit, callback),
  },
  log: {
    list: (query?: { level?: LogLevel; keyword?: string; limit?: number }) =>
      ipcRenderer.invoke(IpcChannels.logList, query),
    clear: () => ipcRenderer.invoke(IpcChannels.logClear),
  },
  settings: {
    get: () => ipcRenderer.invoke(IpcChannels.settingsGet),
    update: (input: Partial<AppSettings>) => ipcRenderer.invoke(IpcChannels.settingsUpdate, input),
  },
  dialog: {
    openPrivateKey: () => ipcRenderer.invoke(IpcChannels.dialogOpenPrivateKey),
  },
  onSshEnvironmentChanged: (callback: (event: SshEnvironment) => void) =>
    subscribe(IpcChannels.sshEnvironmentChanged, callback),
};

contextBridge.exposeInMainWorld('desktop', api);

export type { HostKeyCandidate };
