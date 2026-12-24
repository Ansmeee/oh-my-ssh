import type { HostKeyCandidate, SshEnvironment } from '../../shared/types';
import { AppError } from '../errors';
import { ErrorCodes } from '../../shared/constants/errors';
import type { HostRepository } from '../database/repositories';
import { SshBinaryResolver } from '../engine/ssh/binary-resolver';
import { HostKeyService } from '../engine/ssh/host-key';
import type { TunnelService } from './tunnel-service';

export class SshService {
  constructor(
    private readonly resolver: SshBinaryResolver,
    private readonly hosts: HostRepository,
    private readonly hostKeys: HostKeyService,
    private readonly tunnels: TunnelService,
  ) {}

  detect(): Promise<SshEnvironment> {
    return this.resolver.detect();
  }

  testConnection(hostId: string): Promise<boolean> {
    return this.tunnels.testConnection(hostId);
  }

  async inspectHostKey(hostId: string): Promise<HostKeyCandidate> {
    const host = this.hosts.get(hostId);
    if (!host) throw new AppError(ErrorCodes.NOT_FOUND, 'SSH 主机不存在');
    return this.hostKeys.inspect(host);
  }

  async confirmHostKey(hostId: string): Promise<boolean> {
    const host = this.hosts.get(hostId);
    if (!host) throw new AppError(ErrorCodes.NOT_FOUND, 'SSH 主机不存在');
    await this.hostKeys.confirm(host);
    return true;
  }
}
