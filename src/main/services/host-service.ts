import { randomUUID } from 'node:crypto';
import { AppError } from '../errors';
import { ErrorCodes } from '../../shared/constants/errors';
import type { HostConfig, HostCreateInput } from '../../shared/types';
import type { HostRepository, TunnelRepository } from '../database/repositories';
import type { TunnelService } from './tunnel-service';

export class HostService {
  constructor(
    private readonly hosts: HostRepository,
    private readonly tunnels: TunnelRepository,
    private readonly tunnelService: () => TunnelService,
  ) {}

  list(): HostConfig[] {
    return this.hosts.list();
  }

  get(id: string): HostConfig {
    const host = this.hosts.get(id);
    if (!host) throw new AppError(ErrorCodes.NOT_FOUND, 'SSH 主机不存在');
    return host;
  }

  async create(input: HostCreateInput): Promise<HostConfig> {
    const now = Date.now();
    const id = randomUUID();
    let secret: string | undefined;
    if (input.authType === 'password') {
      if (!input.password) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, '密码认证必须提供登录密码');
      }
      secret = input.password;
    } else {
      if (!input.privateKeyPath) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, '私钥认证必须提供私钥路径');
      }
      if (input.passphrase) secret = input.passphrase;
    }
    return this.hosts.insert(
      {
        id,
        name: input.name,
        host: input.host,
        port: input.port,
        username: input.username,
        authType: input.authType,
        privateKeyPath: input.authType === 'private_key' ? input.privateKeyPath : undefined,
        createdAt: now,
        updatedAt: now,
      },
      secret,
    );
  }

  async update(
    id: string,
    input: Partial<HostCreateInput> & {
      passphrase?: string | null;
      privateKeyPath?: string | null;
      password?: string | null;
    },
  ): Promise<HostConfig> {
    const current = this.get(id);
    const authType = input.authType ?? current.authType;
    const next: HostConfig = {
      ...current,
      name: input.name ?? current.name,
      host: input.host ?? current.host,
      port: input.port ?? current.port,
      username: input.username ?? current.username,
      authType,
      privateKeyPath:
        authType === 'password'
          ? undefined
          : input.privateKeyPath === null
            ? undefined
            : (input.privateKeyPath ?? current.privateKeyPath),
      updatedAt: Date.now(),
    };

    if (authType === 'private_key' && !next.privateKeyPath) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '私钥认证必须提供私钥路径');
    }

    if (authType === 'password') {
      const password = typeof input.password === 'string' ? input.password : '';
      if (password) {
        this.hosts.setSecret(id, password);
        next.hasSecret = true;
      } else if (current.authType !== 'password' || !current.hasSecret) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, '密码认证必须提供登录密码');
      } else {
        next.hasSecret = true;
      }
    } else if (input.passphrase === null || input.passphrase === '') {
      this.hosts.setSecret(id, null);
      next.hasSecret = false;
    } else if (typeof input.passphrase === 'string') {
      this.hosts.setSecret(id, input.passphrase);
      next.hasSecret = true;
    } else if (current.authType === 'password') {
      this.hosts.setSecret(id, null);
      next.hasSecret = false;
    }

    this.hosts.update(next);
    return this.get(id);
  }

  async delete(id: string): Promise<void> {
    this.get(id);
    const related = this.tunnels.listByHost(id);
    const runtime = this.tunnelService();
    for (const tunnel of related) {
      const status = runtime.status(tunnel.id);
      if (status === 'running' || status === 'starting' || status === 'stopping') {
        throw new AppError(ErrorCodes.TUNNEL_RUNNING, '该主机下仍有运行中的隧道，请先停止后再删除');
      }
    }
    this.hosts.delete(id);
  }
}
