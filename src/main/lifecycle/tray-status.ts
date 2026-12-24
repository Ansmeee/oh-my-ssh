export interface TrayTunnelSummary {
  name: string;
  startedAt?: number;
}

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

export function formatTrayTitle(options: {
  tunnels: TrayTunnelSummary[];
  uploadBytesPerSec: number;
  downloadBytesPerSec: number;
  now?: number;
}): string {
  if (options.tunnels.length === 0) {
    return 'Oh-My-SSH · 无运行隧道';
  }
  const now = options.now ?? Date.now();
  const names = options.tunnels.map((item) => item.name).join(', ');
  const startedAt = options.tunnels
    .map((item) => item.startedAt)
    .filter((value): value is number => typeof value === 'number')
    .sort((left, right) => left - right)[0];
  const duration = startedAt ? formatDuration(now - startedAt) : '00:00:00';
  return `${names} · ${duration} · ↑${formatRate(options.uploadBytesPerSec)} ↓${formatRate(options.downloadBytesPerSec)}`;
}
