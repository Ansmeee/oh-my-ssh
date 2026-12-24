import type { TunnelStatus } from '../../shared/types';

export interface TrayTunnelSummary {
  name: string;
  status: TunnelStatus;
  startedAt?: number;
  uploadBytesPerSec?: number;
  downloadBytesPerSec?: number;
}

const STATUS_LABEL: Record<TunnelStatus, string> = {
  stopped: '已停止',
  starting: '启动中',
  running: '运行中',
  stopping: '停止中',
  failed: '失败',
};

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

export function formatRate(bytesPerSec: number): string {
  const value = Math.max(0, bytesPerSec);
  if (value < 1024) return `${Math.round(value)} B/s`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB/s`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatTrayTitle(runningCount: number): string {
  if (runningCount <= 0) return 'Oh-My-SSH';
  return `Oh-My-SSH · ${runningCount} 运行中`;
}

export function formatTrayTunnelLabel(tunnel: TrayTunnelSummary, now = Date.now()): string {
  const parts = [tunnel.name, STATUS_LABEL[tunnel.status]];
  if (tunnel.status === 'running' && tunnel.startedAt) {
    parts.push(formatDuration(now - tunnel.startedAt));
  }
  if (tunnel.status === 'running') {
    parts.push(`↑${formatRate(tunnel.uploadBytesPerSec ?? 0)} ↓${formatRate(tunnel.downloadBytesPerSec ?? 0)}`);
  }
  return parts.join('  ');
}

export function formatTraySummaryLabel(uploadBytesPerSec: number, downloadBytesPerSec: number): string {
  return `汇总  ↑${formatRate(uploadBytesPerSec)} ↓${formatRate(downloadBytesPerSec)}`;
}
