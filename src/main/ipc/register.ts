import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { ZodError, type ZodType } from 'zod';
import { IpcChannels } from '../../shared/constants/ipc';
import { ErrorCodes } from '../../shared/constants/errors';
import type { ApiResult } from '../../shared/types';
import {
  formatZodError,
  HostCreateSchema,
  HostKeyConfirmSchema,
  HostUpdateSchema,
  LogQuerySchema,
  SettingsUpdateSchema,
  TunnelCreateSchema,
  TunnelUpdateSchema,
  UuidSchema,
} from '../../shared/schemas';
import { AppError, toAppError } from '../errors';
import type { HostService } from '../services/host-service';
import type { LogService } from '../services/log-service';
import type { SshService } from '../services/ssh-service';
import type { TunnelService } from '../services/tunnel-service';
import type { SettingsRepository } from '../database/repositories';

export interface IpcServices {
  hosts: HostService;
  tunnels: TunnelService;
  logs: LogService;
  ssh: SshService;
  settings: SettingsRepository;
  onSettingsChanged: () => Promise<void>;
}

function ok<T>(data: T): ApiResult<T> {
  return { success: true, data };
}

function fail(error: unknown): ApiResult<never> {
  if (error instanceof ZodError) {
    return { success: false, error: { code: ErrorCodes.VALIDATION_ERROR, message: formatZodError(error) } };
  }
  const appError = toAppError(error);
  return {
    success: false,
    error: { code: appError.code, message: appError.message, details: appError.details },
  };
}

function assertTrustedSender(event: IpcMainInvokeEvent, window: BrowserWindow | null): void {
  if (!window || window.isDestroyed() || event.sender !== window.webContents) {
    throw new AppError(ErrorCodes.PERMISSION_DENIED, '拒绝来自非可信窗口的 IPC 请求');
  }
  const url = event.senderFrame?.url ?? '';
  const allowed = url.startsWith('file://') || url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:');
  if (!allowed) {
    throw new AppError(ErrorCodes.PERMISSION_DENIED, '拒绝来自非可信来源的 IPC 请求');
  }
}

function parse<T>(schema: ZodType<T>, value: unknown): T {
  return schema.parse(value);
}

export function registerIpc(getWindow: () => BrowserWindow | null, services: IpcServices): void {
  const handle = <T>(channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T> | T) => {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        assertTrustedSender(event, getWindow());
        const data = await listener(event, ...args);
        return ok(data);
      } catch (error) {
        return fail(error);
      }
    });
  };

  handle(IpcChannels.sshDetect, () => services.ssh.detect());
  handle(IpcChannels.sshTestConnection, (_event, hostId) => services.ssh.testConnection(parse(UuidSchema, hostId)));
  handle(IpcChannels.sshInspectHostKey, (_event, hostId) => services.ssh.inspectHostKey(parse(UuidSchema, hostId)));
  handle(IpcChannels.sshConfirmHostKey, (_event, payload) => {
    const input = parse(HostKeyConfirmSchema, payload);
    return services.ssh.confirmHostKey(input.hostId);
  });

  handle(IpcChannels.hostList, () => services.hosts.list());
  handle(IpcChannels.hostCreate, (_event, input) => services.hosts.create(parse(HostCreateSchema, input)));
  handle(IpcChannels.hostUpdate, (_event, id, input) =>
    services.hosts.update(parse(UuidSchema, id), parse(HostUpdateSchema, input) as Parameters<HostService['update']>[1]),
  );
  handle(IpcChannels.hostDelete, async (_event, id) => {
    await services.hosts.delete(parse(UuidSchema, id));
    return true;
  });

  handle(IpcChannels.tunnelList, () => services.tunnels.list());
  handle(IpcChannels.tunnelCreate, (_event, input) => services.tunnels.create(parse(TunnelCreateSchema, input)));
  handle(IpcChannels.tunnelUpdate, (_event, id, input) =>
    services.tunnels.update(parse(UuidSchema, id), parse(TunnelUpdateSchema, input) as Parameters<TunnelService['update']>[1]),
  );
  handle(IpcChannels.tunnelDelete, async (_event, id) => {
    await services.tunnels.delete(parse(UuidSchema, id));
    return true;
  });
  handle(IpcChannels.tunnelStart, async (_event, id) => {
    await services.tunnels.start(parse(UuidSchema, id));
    return true;
  });
  handle(IpcChannels.tunnelStop, async (_event, id) => {
    await services.tunnels.stop(parse(UuidSchema, id));
    return true;
  });
  handle(IpcChannels.tunnelRestart, async (_event, id) => {
    await services.tunnels.restart(parse(UuidSchema, id));
    return true;
  });
  handle(IpcChannels.tunnelStatus, (_event, id) => services.tunnels.status(parse(UuidSchema, id)));
  handle(IpcChannels.tunnelRuntime, () => services.tunnels.runtimeList());

  handle(IpcChannels.logList, (_event, query) => services.logs.list(parse(LogQuerySchema, query) ?? {}));
  handle(IpcChannels.logClear, () => {
    services.logs.clear();
    return true;
  });

  handle(IpcChannels.settingsGet, () => services.settings.get());
  handle(IpcChannels.settingsUpdate, async (_event, input) => {
    const next = services.settings.update(parse(SettingsUpdateSchema, input));
    await services.onSettingsChanged();
    return next;
  });

  handle(IpcChannels.dialogOpenPrivateKey, async () => {
    const current = getWindow();
    if (!current || current.isDestroyed()) return null;
    const result = await dialog.showOpenDialog(current, {
      title: '选择 SSH 私钥',
      properties: ['openFile'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  const send = (channel: string, payload: unknown) => {
    const current = getWindow();
    if (current && !current.isDestroyed()) current.webContents.send(channel, payload);
  };
  services.tunnels.on('status', (payload) => send(IpcChannels.tunnelStatusChanged, payload));
  services.tunnels.on('log', (payload) => send(IpcChannels.tunnelLog, payload));
  services.tunnels.on('processExit', (payload) => send(IpcChannels.tunnelProcessExit, payload));
}
