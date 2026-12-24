import type { TunnelStatus } from '../../../shared/types';

const TRANSITIONS: Record<TunnelStatus, TunnelStatus[]> = {
  stopped: ['starting'],
  starting: ['running', 'failed', 'stopping'],
  running: ['stopping', 'failed'],
  stopping: ['stopped', 'failed'],
  failed: ['starting', 'stopped'],
};

export function canTransition(from: TunnelStatus, to: TunnelStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TunnelStatus, to: TunnelStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`非法状态转换: ${from} -> ${to}`);
  }
}

export function isBusy(status: TunnelStatus): boolean {
  return status === 'starting' || status === 'stopping';
}

export function isActive(status: TunnelStatus): boolean {
  return status === 'starting' || status === 'running' || status === 'stopping';
}
