import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { AppError } from '../errors';
import { ErrorCodes } from '../../shared/constants/errors';
import type {
  HostConfig,
  TunnelConfig,
  TunnelCreateInput,
  TunnelProcessExitEvent,
  TunnelRuntime,
  TunnelStatus,
  TunnelStatusEvent,
} from '../../shared/types';
import type { HostRepository, InstanceRepository, TunnelRepository } from '../database/repositories';
import { ProcessManager } from '../engine/process/process-manager';
import { SshBinaryResolver } from '../engine/ssh/binary-resolver';
import { buildSshCommand, buildTestConnectionCommand } from '../engine/ssh/command-builder';
import { HostKeyService } from '../engine/ssh/host-key';
import {
  checkPortFree,
  checkPortListening,
  needsLocalListenCheck,
  parseSshOutput,
  probeTarget,
} from '../engine/ssh/readiness';
import { assertTransition, isActive, isBusy } from '../engine/ssh/state-machine';
import {
  classifyFailure,
  MAX_RECONNECT_ATTEMPTS,
  reconnectDelayMs,
  shouldRetry,
} from '../engine/reconnect/policy';
import { buildAskpassEnv, createPassphraseFile, ensureAskpassHelper } from '../security/askpass';
import { redactSecrets } from '../security/redact';
import type { LogService } from './log-service';
import { SSH_TEST_TIMEOUT_MS, TUNNEL_START_TIMEOUT_MS } from '../../shared/constants/timeouts';
import fs from 'node:fs';

interface RuntimeState extends TunnelRuntime {
  stderr: string;
  userStop: boolean;
  startTimedOut: boolean;
  readyAuthenticated: boolean;
  readyForward: boolean;
}

export interface TunnelServiceEvents {
  status: (event: TunnelStatusEvent) => void;
  processExit: (event: TunnelProcessExitEvent) => void;
}

function emptyRuntime(tunnelId: string): RuntimeState {
  return {
    tunnelId,
    status: 'stopped',
    reconnectCount: 0,
    targetReachability: 'unknown',
    stderr: '',
    userStop: false,
    startTimedOut: false,
    readyAuthenticated: false,
    readyForward: false,
  };
}

export class TunnelService extends EventEmitter {
  private readonly runtimes = new Map<string, RuntimeState>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly reconnectTimers = new Map<string, NodeJS.Timeout>();
  private readonly startTimers = new Map<string, NodeJS.Timeout>();
  private shuttingDown = false;

  constructor(
    private readonly tunnels: TunnelRepository,
    private readonly hosts: HostRepository,
    private readonly instances: InstanceRepository,
    private readonly processes: ProcessManager,
    private readonly resolver: SshBinaryResolver,
    private readonly hostKeys: HostKeyService,
    private readonly logs: LogService,
    private readonly askpassDir: string,
    private readonly globalKnownHostsPath = os.platform() === 'win32' ? 'NUL' : '/dev/null',
  ) {
    super();
    this.processes.on('stderr', ({ id, message }: { id: string; message: string }) => {
      this.onStderr(id, message);
    });
    this.processes.on('exit', ({ id, code, signal }: { id: string; code: number | null; signal: string | null }) => {
      void this.onProcessExit(id, code, signal);
    });
    this.processes.on('process-error', ({ id, error }: { id: string; error: Error }) => {
      void this.onProcessError(id, error);
    });
  }

  list(): TunnelConfig[] {
    return this.tunnels.list();
  }

  runtimeList(): TunnelRuntime[] {
    return this.tunnels.list().map((tunnel) => this.publicRuntime(tunnel.id));
  }

  status(id: string): TunnelStatus {
    this.requireTunnel(id);
    return this.getRuntime(id).status;
  }

  runtime(id: string): TunnelRuntime {
    this.requireTunnel(id);
    return this.publicRuntime(id);
  }

  create(input: TunnelCreateInput): TunnelConfig {
    if (!this.hosts.get(input.hostId)) {
      throw new AppError(ErrorCodes.NOT_FOUND, '关联的 SSH 主机不存在');
    }
    const now = Date.now();
    const tunnel = this.tunnels.insert({
      id: randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    });
    this.runtimes.set(tunnel.id, emptyRuntime(tunnel.id));
    return tunnel;
  }

  update(
    id: string,
    input: Partial<TunnelCreateInput> & { remoteHost?: string | null; remotePort?: number | null },
  ): TunnelConfig {
    const current = this.requireTunnel(id);
    const runtime = this.getRuntime(id);
    if (isActive(runtime.status)) {
      throw new AppError(ErrorCodes.TUNNEL_RUNNING, '运行中的隧道不能修改，请先停止');
    }
    const next: TunnelConfig = {
      ...current,
      ...input,
      remoteHost: input.remoteHost === undefined ? current.remoteHost : (input.remoteHost ?? undefined),
      remotePort: input.remotePort === undefined ? current.remotePort : (input.remotePort ?? undefined),
      updatedAt: Date.now(),
    };
    if (next.type !== 'dynamic' && (!next.remoteHost || !next.remotePort)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Local/Remote 隧道必须提供远端地址和端口');
    }
    if (!this.hosts.get(next.hostId)) {
      throw new AppError(ErrorCodes.NOT_FOUND, '关联的 SSH 主机不存在');
    }
    return this.tunnels.update(next);
  }

  async delete(id: string): Promise<void> {
    await this.serialize(id, async () => {
      const runtime = this.getRuntime(id);
      if (isActive(runtime.status)) {
        throw new AppError(ErrorCodes.TUNNEL_RUNNING, '运行中的隧道禁止直接删除，请先停止');
      }
      this.requireTunnel(id);
      this.clearReconnect(id);
      this.tunnels.delete(id);
      this.runtimes.delete(id);
    });
  }

  async start(id: string, reconnectCount = 0): Promise<void> {
    await this.serialize(id, () => this.startLocked(id, reconnectCount));
  }

  async stop(id: string): Promise<void> {
    const runtime = this.getRuntime(id);
    if (runtime.status === 'starting') {
      runtime.userStop = true;
      this.clearStartTimer(id);
      if (runtime.instanceId && this.processes.get(runtime.instanceId)) {
        await this.processes.stop(runtime.instanceId);
      }
    }
    await this.serialize(id, () => this.stopLocked(id, true));
  }

  async restart(id: string): Promise<void> {
    await this.serialize(id, async () => {
      await this.stopLocked(id, true);
      await this.startLocked(id, 0);
    });
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  async stopAll(): Promise<void> {
    this.shuttingDown = true;
    for (const id of this.reconnectTimers.keys()) this.clearReconnect(id);
    const ids = this.tunnels.list().map((item) => item.id);
    await Promise.all(ids.map((id) => this.serialize(id, () => this.stopLocked(id, true))));
    await this.processes.stopAll();
  }

  async testConnection(hostId: string): Promise<boolean> {
    const host = this.hosts.get(hostId);
    if (!host) throw new AppError(ErrorCodes.NOT_FOUND, 'SSH 主机不存在');
    await this.ensureHostKeyTrusted(host);
    const binary = await this.resolver.resolve();
    const command = buildTestConnectionCommand(
      binary.path,
      host,
      this.hostKeys.getKnownHostsPath(),
      this.globalKnownHostsPath,
    );
    const env = await this.buildEnv(host);
    const result = await this.runOnce(command.executable, command.args, env, SSH_TEST_TIMEOUT_MS);
    this.cleanupAskpass(env);
    if (result.code === 0) return true;
    const message = redactSecrets(result.stderr || result.stdout || '连接失败');
    if (this.hostKeys.detectChange(message) || /host key verification failed/i.test(message)) {
      throw new AppError(ErrorCodes.HOST_KEY_CHANGED, 'Host Key 校验失败，已阻断连接，请人工核验');
    }
    const kind = classifyFailure(message);
    if (kind === 'auth') throw new AppError(ErrorCodes.AUTH_FAILED, 'SSH 认证失败，请检查私钥或密码');
    throw new AppError(ErrorCodes.CONNECTION_FAILED, message.trim() || 'SSH 连接失败');
  }

  private async startLocked(id: string, reconnectCount: number): Promise<void> {
    const tunnel = this.requireTunnel(id);
    if (!tunnel.enabled) throw new AppError(ErrorCodes.TUNNEL_DISABLED, '隧道已禁用');
    const runtime = this.getRuntime(id);
    if (runtime.status === 'running' || runtime.status === 'starting') {
      throw new AppError(ErrorCodes.DUPLICATE_START, '隧道已在启动或运行中，拒绝重复启动');
    }
    if (isBusy(runtime.status)) {
      throw new AppError(ErrorCodes.TUNNEL_BUSY, '隧道正在启停，请稍后再试');
    }

    const host = this.hosts.get(tunnel.hostId);
    if (!host) throw new AppError(ErrorCodes.NOT_FOUND, '关联的 SSH 主机不存在');
    await this.ensureHostKeyTrusted(host);

    if (needsLocalListenCheck(tunnel.type) || tunnel.type === 'remote') {
      if (tunnel.type !== 'remote') {
        const free = await checkPortFree(tunnel.localHost, tunnel.localPort);
        if (!free) {
          throw new AppError(
            ErrorCodes.PORT_IN_USE,
            `本地端口冲突：${tunnel.localHost}:${tunnel.localPort} 已被占用`,
          );
        }
      }
    }

    const binary = await this.resolver.resolve();
    const command = buildSshCommand(
      binary.path,
      host,
      tunnel,
      this.hostKeys.getKnownHostsPath(),
      this.globalKnownHostsPath,
    );

    runtime.userStop = false;
    runtime.startTimedOut = false;
    this.transition(id, 'starting', reconnectCount ? '正在自动重连' : '正在启动隧道');
    const instanceId = randomUUID();
    const now = Date.now();
    runtime.instanceId = instanceId;
    runtime.stderr = '';
    runtime.readyAuthenticated = false;
    runtime.readyForward = false;
    this.armStartTimer(id);
    runtime.reconnectCount = reconnectCount;
    runtime.errorMessage = undefined;
    runtime.targetReachability = 'unknown';
    this.instances.insert({
      id: instanceId,
      tunnelId: id,
      status: 'starting',
      reconnectCount,
      createdAt: now,
      updatedAt: now,
    });
    this.logs.event({
      instanceId,
      tunnelId: id,
      level: 'info',
      eventType: 'start',
      message: `开始启动隧道 ${tunnel.name}`,
    });

    let env: NodeJS.ProcessEnv | undefined;
    try {
      env = await this.buildEnv(host);
      this.assertStartActive(id);
      const managed = this.processes.start(instanceId, command.executable, command.args, { env });
      runtime.pid = managed.child.pid;
      this.instances.update({
        id: instanceId,
        status: 'starting',
        pid: managed.child.pid,
        startedAt: now,
        reconnectCount,
        updatedAt: Date.now(),
      });
      await this.waitUntilReady(id, tunnel, TUNNEL_START_TIMEOUT_MS);
      this.assertStartActive(id);
      this.cleanupAskpass(env);
      this.clearStartTimer(id);
      runtime.startedAt = Date.now();
      runtime.pid = managed.child.pid;
      this.transition(id, 'running', 'SSH 转发已建立');
      this.instances.update({
        id: instanceId,
        status: 'running',
        pid: runtime.pid,
        startedAt: runtime.startedAt,
        reconnectCount,
        updatedAt: Date.now(),
      });
      this.logs.event({
        instanceId,
        tunnelId: id,
        level: 'info',
        eventType: 'running',
        message: `隧道 ${tunnel.name} 已进入 Running`,
      });
      void this.refreshTargetReachability(id);
    } catch (error) {
      if (env) this.cleanupAskpass(env);
      this.clearStartTimer(id);
      if (runtime.userStop) {
        await this.stopLocked(id, true);
        return;
      }
      if (this.getRuntime(id).status !== 'starting') {
        return;
      }
      const message = runtime.startTimedOut
        ? '等待隧道就绪超时'
        : error instanceof Error
          ? error.message
          : '启动失败';
      await this.failStart(id, message);
      throw error instanceof AppError ? error : new AppError(ErrorCodes.CONNECTION_FAILED, message);
    }
  }

  private async waitUntilReady(tunnelId: string, tunnel: TunnelConfig, timeoutMs: number): Promise<void> {
    const runtime = this.getRuntime(tunnelId);
    const instanceId = runtime.instanceId;
    if (!instanceId) throw new AppError(ErrorCodes.INTERNAL, '缺少运行实例');
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      this.assertStartActive(tunnelId);
      if (!this.processes.get(instanceId)) {
        throw new AppError(ErrorCodes.CONNECTION_FAILED, runtime.stderr.trim() || 'SSH 进程已退出，隧道未能就绪');
      }
      if (needsLocalListenCheck(tunnel.type)) {
        const listening = await checkPortListening(
          tunnel.localHost === '0.0.0.0' || tunnel.localHost === '::' ? '127.0.0.1' : tunnel.localHost,
          tunnel.localPort,
        );
        if (listening) return;
      } else if (runtime.readyAuthenticated && runtime.readyForward) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    throw new AppError(ErrorCodes.CONNECTION_FAILED, runtime.stderr.trim() || '等待隧道就绪超时');
  }

  private async stopLocked(id: string, userStop: boolean): Promise<void> {
    const runtime = this.getRuntime(id);
    this.clearReconnect(id);
    this.clearStartTimer(id);
    runtime.userStop = userStop;
    if (runtime.status === 'stopped') return;
    if (runtime.status === 'failed' && !runtime.instanceId) {
      this.transition(id, 'stopped', '已停止');
      return;
    }
    if (runtime.status === 'failed') {
      runtime.status = 'stopped';
    } else if (runtime.status !== 'stopping') {
      this.transition(id, 'stopping', userStop ? '正在停止隧道' : '正在回收进程');
    }
    if (runtime.instanceId) {
      await this.processes.stop(runtime.instanceId);
      this.instances.update({
        id: runtime.instanceId,
        status: 'stopped',
        pid: undefined,
        startedAt: runtime.startedAt,
        stoppedAt: Date.now(),
        reconnectCount: runtime.reconnectCount,
        updatedAt: Date.now(),
      });
      this.logs.event({
        instanceId: runtime.instanceId,
        tunnelId: id,
        level: 'info',
        eventType: 'stop',
        message: userStop ? '用户停止隧道' : '隧道已停止',
      });
    }
    runtime.pid = undefined;
    runtime.startedAt = undefined;
    runtime.instanceId = undefined;
    runtime.targetReachability = 'unknown';
    if (runtime.status !== 'stopped') {
      this.transition(id, 'stopped', '已停止');
    } else {
      this.publish(id);
    }
  }

  private async failStart(id: string, message: string): Promise<void> {
    const runtime = this.getRuntime(id);
    this.clearStartTimer(id);
    const clean = redactSecrets(message);
    if (runtime.instanceId) {
      await this.processes.stop(runtime.instanceId);
      this.instances.update({
        id: runtime.instanceId,
        status: 'failed',
        errorMessage: clean,
        stoppedAt: Date.now(),
        reconnectCount: runtime.reconnectCount,
        updatedAt: Date.now(),
      });
      this.logs.event({
        instanceId: runtime.instanceId,
        tunnelId: id,
        level: 'error',
        eventType: 'failed',
        message: clean,
      });
    }
    runtime.errorMessage = clean;
    runtime.pid = undefined;
    if (runtime.status === 'starting' || runtime.status === 'running') {
      this.transition(id, 'failed', clean);
    }
    this.maybeReconnect(id, clean);
  }

  private onStderr(instanceId: string, chunk: string): void {
    const runtime = [...this.runtimes.values()].find((item) => item.instanceId === instanceId);
    if (!runtime) return;
    runtime.stderr += chunk;
    this.logs.raw(runtime.tunnelId, chunk);
    const parsed = parseSshOutput(runtime.stderr);
    if (parsed.authenticated) runtime.readyAuthenticated = true;
    if (parsed.localListening || parsed.remoteReady) runtime.readyForward = true;
    this.emit('log', {
      tunnelId: runtime.tunnelId,
      instanceId,
      level: 'debug',
      eventType: 'ssh-stderr',
      message: redactSecrets(chunk).trim(),
      timestamp: Date.now(),
    });
  }

  private async onProcessExit(instanceId: string, code: number | null, signal: string | null): Promise<void> {
    const runtime = [...this.runtimes.values()].find((item) => item.instanceId === instanceId);
    if (!runtime) return;
    this.emit('processExit', {
      tunnelId: runtime.tunnelId,
      instanceId,
      exitCode: code,
      signal,
      timestamp: Date.now(),
    } satisfies TunnelProcessExitEvent);

    if (runtime.status === 'stopping' || runtime.status === 'stopped' || runtime.userStop || this.shuttingDown) {
      return;
    }
    if (runtime.status === 'starting') {
      return;
    }
    const message = runtime.stderr.trim() || `SSH 进程退出，code=${code ?? 'null'} signal=${signal ?? 'null'}`;
    runtime.errorMessage = redactSecrets(message);
    this.instances.update({
      id: instanceId,
      status: 'failed',
      exitCode: code ?? undefined,
      errorMessage: runtime.errorMessage,
      stoppedAt: Date.now(),
      reconnectCount: runtime.reconnectCount,
      updatedAt: Date.now(),
    });
    this.logs.event({
      instanceId,
      tunnelId: runtime.tunnelId,
      level: 'error',
      eventType: 'exit',
      message: runtime.errorMessage,
    });
    runtime.pid = undefined;
    if (runtime.status === 'running') {
      this.transition(runtime.tunnelId, 'failed', runtime.errorMessage);
    }
    this.maybeReconnect(runtime.tunnelId, runtime.errorMessage);
  }

  private async onProcessError(instanceId: string, error: Error): Promise<void> {
    const runtime = [...this.runtimes.values()].find((item) => item.instanceId === instanceId);
    if (!runtime) return;
    runtime.stderr += error.message;
    if (runtime.status === 'starting') return;
    await this.failStart(runtime.tunnelId, error.message);
  }

  private maybeReconnect(tunnelId: string, message: string): void {
    if (this.shuttingDown) return;
    const tunnel = this.tunnels.get(tunnelId);
    const runtime = this.getRuntime(tunnelId);
    if (!tunnel?.autoReconnect || runtime.userStop) return;
    const kind = classifyFailure(message);
    if (!shouldRetry(kind)) {
      this.logs.event({
        instanceId: runtime.instanceId ?? tunnelId,
        tunnelId,
        level: 'warn',
        eventType: 'reconnect-skip',
        message: `失败类型 ${kind}，不自动重连`,
      });
      return;
    }
    if (runtime.reconnectCount >= MAX_RECONNECT_ATTEMPTS) {
      this.logs.event({
        instanceId: runtime.instanceId ?? tunnelId,
        tunnelId,
        level: 'error',
        eventType: 'reconnect-giveup',
        message: '连续失败达到上限，等待人工处理',
      });
      return;
    }
    const next = runtime.reconnectCount + 1;
    const delay = reconnectDelayMs(next);
    this.clearReconnect(tunnelId);
    const timer = setTimeout(() => {
      this.reconnectTimers.delete(tunnelId);
      void this.start(tunnelId, next).catch(() => undefined);
    }, delay);
    this.reconnectTimers.set(tunnelId, timer);
  }

  private async refreshTargetReachability(tunnelId: string): Promise<void> {
    const tunnel = this.tunnels.get(tunnelId);
    const runtime = this.getRuntime(tunnelId);
    if (!tunnel || runtime.status !== 'running') return;
    if (tunnel.type === 'dynamic') {
      runtime.targetReachability = 'not_applicable';
      this.publish(tunnelId);
      return;
    }
    const host = tunnel.type === 'local' ? tunnel.localHost : tunnel.localHost;
    const port = tunnel.localPort;
    const ok = await probeTarget(host, port);
    runtime.targetReachability = ok ? 'reachable' : 'unreachable';
    this.publish(tunnelId);
  }

  private async ensureHostKeyTrusted(host: HostConfig): Promise<void> {
    if (this.hostKeys.hasTrustedKey(host)) return;
    const candidate = await this.hostKeys.inspect(host);
    throw new AppError(ErrorCodes.HOST_KEY_UNKNOWN, '首次连接需要确认 Host Key 指纹', candidate);
  }

  private async buildEnv(host: HostConfig): Promise<NodeJS.ProcessEnv> {
    const secret = this.hosts.getSecret(host.id);
    if (!secret) {
      if (host.authType === 'password') {
        throw new AppError(ErrorCodes.AUTH_FAILED, '密码认证主机尚未保存登录密码');
      }
      return { ...process.env };
    }
    const helper = ensureAskpassHelper(this.askpassDir);
    const file = createPassphraseFile(secret);
    return buildAskpassEnv(helper, file);
  }

  private cleanupAskpass(env: NodeJS.ProcessEnv): void {
    const file = env.SSH_TUNNEL_ASKPASS_FILE;
    if (file) fs.rmSync(file, { force: true });
  }

  private runOnce(
    executable: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(executable, args, {
        shell: false,
        windowsHide: true,
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
      });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new AppError(ErrorCodes.CONNECTION_FAILED, 'SSH 连接测试超时'));
      }, timeoutMs);
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    });
  }

  private serialize<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(id) ?? Promise.resolve();
    const next = previous.then(task, task);
    this.locks.set(
      id,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  private requireTunnel(id: string): TunnelConfig {
    const tunnel = this.tunnels.get(id);
    if (!tunnel) throw new AppError(ErrorCodes.NOT_FOUND, '隧道不存在');
    return tunnel;
  }

  private getRuntime(id: string): RuntimeState {
    let runtime = this.runtimes.get(id);
    if (!runtime) {
      runtime = emptyRuntime(id);
      this.runtimes.set(id, runtime);
    }
    return runtime;
  }

  private publicRuntime(id: string): TunnelRuntime {
    const runtime = this.getRuntime(id);
    return {
      tunnelId: runtime.tunnelId,
      instanceId: runtime.instanceId,
      status: runtime.status,
      pid: runtime.pid,
      startedAt: runtime.startedAt,
      errorMessage: runtime.errorMessage,
      reconnectCount: runtime.reconnectCount,
      targetReachability: runtime.targetReachability,
    };
  }

  private transition(id: string, status: TunnelStatus, message?: string): void {
    const runtime = this.getRuntime(id);
    if (runtime.status !== status) {
      assertTransition(runtime.status, status);
      runtime.status = status;
    }
    if (status === 'failed' && message) runtime.errorMessage = message;
    this.publish(id, message);
  }

  private publish(id: string, message?: string): void {
    const runtime = this.publicRuntime(id);
    this.emit('status', {
      tunnelId: id,
      instanceId: runtime.instanceId ?? '',
      status: runtime.status,
      message,
      timestamp: Date.now(),
      runtime,
    } satisfies TunnelStatusEvent);
  }

  private clearReconnect(id: string): void {
    const timer = this.reconnectTimers.get(id);
    if (timer) clearTimeout(timer);
    this.reconnectTimers.delete(id);
  }

  private armStartTimer(id: string): void {
    this.clearStartTimer(id);
    const timer = setTimeout(() => {
      this.startTimers.delete(id);
      const runtime = this.getRuntime(id);
      if (runtime.status !== 'starting') return;
      runtime.startTimedOut = true;
      if (runtime.instanceId) {
        void this.processes.stop(runtime.instanceId);
      }
    }, TUNNEL_START_TIMEOUT_MS);
    this.startTimers.set(id, timer);
  }

  private clearStartTimer(id: string): void {
    const timer = this.startTimers.get(id);
    if (timer) clearTimeout(timer);
    this.startTimers.delete(id);
  }

  private assertStartActive(id: string): void {
    const runtime = this.getRuntime(id);
    if (runtime.userStop) {
      throw new AppError(ErrorCodes.CONNECTION_FAILED, '启动已取消');
    }
    if (runtime.startTimedOut) {
      throw new AppError(ErrorCodes.CONNECTION_FAILED, '等待隧道就绪超时');
    }
  }
}
