import type { LogLevel, TunnelLogEvent, TunnelLogRecord } from '../../shared/types';
import type { LogRepository } from '../database/repositories';
import { RollingLogWriter } from './rolling-log';
import { redactSecrets } from '../security/redact';

export class LogService {
  constructor(
    private readonly logs: LogRepository,
    private readonly rolling: RollingLogWriter,
    private readonly emit: (event: TunnelLogEvent) => void,
  ) {}

  event(options: {
    instanceId: string;
    tunnelId?: string;
    level: LogLevel;
    eventType: string;
    message: string;
  }): void {
    const message = redactSecrets(options.message);
    const timestamp = Date.now();
    this.logs.insert({
      instanceId: options.instanceId,
      level: options.level,
      eventType: options.eventType,
      message,
      createdAt: timestamp,
    });
    this.emit({
      tunnelId: options.tunnelId,
      instanceId: options.instanceId,
      level: options.level,
      eventType: options.eventType,
      message,
      timestamp,
    });
  }

  raw(tunnelId: string, chunk: string): void {
    this.rolling.append(tunnelId, redactSecrets(chunk).replace(/\s+$/, ''));
  }

  list(query?: { level?: LogLevel; keyword?: string; limit?: number }): TunnelLogRecord[] {
    return this.logs.list(query);
  }

  clear(): void {
    this.logs.clear();
  }

  purge(retentionDays: number): void {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    this.logs.purgeOlderThan(cutoff);
    this.rolling.purgeOlderThan(cutoff);
  }
}
