import { describe, expect, it } from 'vitest';
import { formatDuration, formatRate, formatTrayTitle } from '../../src/main/lifecycle/tray-status';
import { parseNettopCsv, TrafficRateTracker } from '../../src/main/engine/traffic';

describe('tray status', () => {
  it('formats duration and rates', () => {
    expect(formatDuration(3661_000)).toBe('01:01:01');
    expect(formatRate(512)).toBe('512 B/s');
    expect(formatRate(2048)).toBe('2.0 KB/s');
  });

  it('summarizes running tunnels with duration and rates', () => {
    const title = formatTrayTitle({
      tunnels: [
        { name: 'AIOPS-MySQL', startedAt: 1_000 },
        { name: 'AIOPS-Redis', startedAt: 2_000 },
      ],
      uploadBytesPerSec: 2048,
      downloadBytesPerSec: 4096,
      now: 1_000 + 65_000,
    });
    expect(title).toBe('AIOPS-MySQL, AIOPS-Redis · 00:01:05 · ↑2.0 KB/s ↓4.0 KB/s');
  });
});

describe('traffic sampler', () => {
  it('parses nettop csv and computes rates', () => {
    const sample = parseNettopCsv(`,bytes_in,bytes_out,\nssh.51090,2000,1000,\nssh.1,10,20,\n`);
    expect(sample.get(51090)).toEqual({ bytesIn: 2000, bytesOut: 1000 });
    const tracker = new TrafficRateTracker();
    tracker.update(new Map([[51090, { bytesIn: 1000, bytesOut: 500 }]]), 1_000);
    tracker.update(sample, 2_000);
    expect(tracker.downloadBytesPerSec).toBe(1000);
    expect(tracker.uploadBytesPerSec).toBe(500);
  });
});
