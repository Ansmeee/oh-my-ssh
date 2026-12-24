import type { ErrorCode } from '../constants/errors';

export type AuthType = 'private_key' | 'password';
export type TunnelType = 'local' | 'remote' | 'dynamic';
export type TunnelStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'failed';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type TargetReachability = 'unknown' | 'reachable' | 'unreachable' | 'not_applicable';

export interface ApiError {
  code: ErrorCode | string;
  message: string;
  details?: unknown;
}

export interface ApiResult<T> {
  success: boolean;
  data?: T;
  error?: ApiError;
}

export interface HostConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  privateKeyPath?: string;
  credentialRef?: string;
  createdAt: number;
  updatedAt: number;
}

export interface HostCreateInput {
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  privateKeyPath?: string;
  passphrase?: string;
  password?: string;
}

export interface TunnelConfig {
  id: string;
  hostId: string;
  name: string;
  type: TunnelType;
  localHost: string;
  localPort: number;
  remoteHost?: string;
  remotePort?: number;
  autoReconnect: boolean;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export type TunnelCreateInput = Omit<TunnelConfig, 'id' | 'createdAt' | 'updatedAt'>;

export interface TunnelRuntime {
  tunnelId: string;
  instanceId?: string;
  status: TunnelStatus;
  pid?: number;
  startedAt?: number;
  errorMessage?: string;
  reconnectCount: number;
  targetReachability: TargetReachability;
}

export interface TunnelStatusEvent {
  tunnelId: string;
  instanceId: string;
  status: TunnelStatus;
  message?: string;
  timestamp: number;
  runtime: TunnelRuntime;
}

export interface TunnelLogEvent {
  tunnelId?: string;
  instanceId?: string;
  level: LogLevel;
  eventType: string;
  message: string;
  timestamp: number;
}

export interface TunnelProcessExitEvent {
  tunnelId: string;
  instanceId: string;
  exitCode: number | null;
  signal: string | null;
  timestamp: number;
}

export interface TunnelLogRecord {
  id: number;
  instanceId: string;
  tunnelId?: string;
  tunnelName?: string;
  level: LogLevel;
  eventType: string;
  message: string;
  createdAt: number;
}

export interface SshEnvironment {
  available: boolean;
  path?: string;
  version?: string;
  source?: 'system' | 'user' | 'bundled';
  error?: string;
}

export interface HostKeyCandidate {
  hostId: string;
  host: string;
  port: number;
  keys: Array<{
    keyType: string;
    fingerprintSha256: string;
    publicKey: string;
  }>;
}

export interface AppSettings {
  sshPath: string;
  logLevel: LogLevel;
  logRetentionDays: number;
}

export interface DashboardStats {
  tunnelTotal: number;
  running: number;
  failed: number;
  hostTotal: number;
  recentEvents: TunnelLogRecord[];
}

export interface DesktopApi {
  ssh: {
    detect(): Promise<ApiResult<SshEnvironment>>;
    testConnection(hostId: string): Promise<ApiResult<boolean>>;
    inspectHostKey(hostId: string): Promise<ApiResult<HostKeyCandidate>>;
    confirmHostKey(hostId: string): Promise<ApiResult<boolean>>;
  };
  host: {
    list(): Promise<ApiResult<HostConfig[]>>;
    create(input: HostCreateInput): Promise<ApiResult<HostConfig>>;
    update(id: string, input: Partial<HostCreateInput>): Promise<ApiResult<HostConfig>>;
    delete(id: string): Promise<ApiResult<boolean>>;
  };
  tunnel: {
    list(): Promise<ApiResult<TunnelConfig[]>>;
    create(input: TunnelCreateInput): Promise<ApiResult<TunnelConfig>>;
    update(id: string, input: Partial<TunnelCreateInput>): Promise<ApiResult<TunnelConfig>>;
    delete(id: string): Promise<ApiResult<boolean>>;
    start(id: string): Promise<ApiResult<boolean>>;
    stop(id: string): Promise<ApiResult<boolean>>;
    restart(id: string): Promise<ApiResult<boolean>>;
    status(id: string): Promise<ApiResult<TunnelStatus>>;
    runtime(): Promise<ApiResult<TunnelRuntime[]>>;
    onStatusChanged(callback: (event: TunnelStatusEvent) => void): () => void;
    onLog(callback: (event: TunnelLogEvent) => void): () => void;
    onProcessExit(callback: (event: TunnelProcessExitEvent) => void): () => void;
  };
  log: {
    list(query?: { level?: LogLevel; keyword?: string; limit?: number }): Promise<ApiResult<TunnelLogRecord[]>>;
    clear(): Promise<ApiResult<boolean>>;
  };
  settings: {
    get(): Promise<ApiResult<AppSettings>>;
    update(input: Partial<AppSettings>): Promise<ApiResult<AppSettings>>;
  };
  dialog: {
    openPrivateKey(): Promise<ApiResult<string | null>>;
  };
  onSshEnvironmentChanged(callback: (event: SshEnvironment) => void): () => void;
}
