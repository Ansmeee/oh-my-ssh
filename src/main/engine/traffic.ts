import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ProcessTraffic {
  bytesIn: number;
  bytesOut: number;
}

export function parseNettopCsv(text: string): Map<number, ProcessTraffic> {
  const result = new Map<number, ProcessTraffic>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(',')) continue;
    const parts = line.split(',');
    const identity = parts[0] ?? '';
    const pidMatch = identity.match(/\.(\d+)$/);
    if (!pidMatch) continue;
    const bytesIn = Number(parts[1] ?? 0);
    const bytesOut = Number(parts[2] ?? 0);
    if (!Number.isFinite(bytesIn) || !Number.isFinite(bytesOut)) continue;
    result.set(Number(pidMatch[1]), { bytesIn, bytesOut });
  }
  return result;
}

export async function sampleProcessTraffic(pids: number[]): Promise<Map<number, ProcessTraffic>> {
  const wanted = new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0));
  if (wanted.size === 0) return new Map();
  if (process.platform !== 'darwin') return new Map();
  try {
    const { stdout } = await execFileAsync('/usr/bin/nettop', ['-P', '-L', '1', '-n', '-x', '-J', 'bytes_in,bytes_out'], {
      timeout: 3000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const sampled = parseNettopCsv(stdout);
    return new Map([...sampled.entries()].filter(([pid]) => wanted.has(pid)));
  } catch {
    return new Map();
  }
}

export interface TrafficRate {
  uploadBytesPerSec: number;
  downloadBytesPerSec: number;
}

export class TrafficRateTracker {
  private previous = new Map<number, ProcessTraffic & { at: number }>();
  private rates = new Map<number, TrafficRate>();
  uploadBytesPerSec = 0;
  downloadBytesPerSec = 0;

  update(sample: Map<number, ProcessTraffic>, now = Date.now()): void {
    let upload = 0;
    let download = 0;
    for (const [pid, current] of sample) {
      const last = this.previous.get(pid);
      let pidUpload = 0;
      let pidDownload = 0;
      if (last && now > last.at) {
        const seconds = (now - last.at) / 1000;
        pidUpload = Math.max(0, current.bytesOut - last.bytesOut) / seconds;
        pidDownload = Math.max(0, current.bytesIn - last.bytesIn) / seconds;
        upload += pidUpload;
        download += pidDownload;
      }
      this.previous.set(pid, { ...current, at: now });
      this.rates.set(pid, { uploadBytesPerSec: pidUpload, downloadBytesPerSec: pidDownload });
    }
    for (const pid of [...this.previous.keys()]) {
      if (!sample.has(pid)) {
        this.previous.delete(pid);
        this.rates.delete(pid);
      }
    }
    this.uploadBytesPerSec = upload;
    this.downloadBytesPerSec = download;
  }

  rateOf(pid: number): TrafficRate {
    return this.rates.get(pid) ?? { uploadBytesPerSec: 0, downloadBytesPerSec: 0 };
  }
}
