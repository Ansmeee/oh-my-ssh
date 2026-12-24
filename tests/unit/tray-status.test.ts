import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  formatRate,
  formatTraySummaryLabel,
  formatTrayTitle,
  formatTrayTunnelLabel,
} from '../../src/main/lifecycle/tray-status';
import { parseNettopCsv, TrafficRateTracker } from '../../src/main/engine/traffic';

describe('tray status', () => {
  it('formats duration and rates', () => {
    expect(formatDuration(3661_000)).toBe('01:01:01');
    expect(formatRate(512)).toBe('512 B/s');
    expect(formatRate(2048)).toBe('2.0 KB/s');
  });

  it('keeps the tray title short', () => {
    expect(formatTrayTitle(0)).toBe('Oh-My-SSH');
    expect(formatTrayTitle(2)).toBe('Oh-My-SSH · 2 运行中');
  });

  it('lists each tunnel status in the tray menu', () => {
    expect(
      formatTrayTunnelLabel(
        {
          name: 'AIOPS-MySQL',
          status: 'running',
          startedAt: 1_000,
          uploadBytesPerSec: 2048,
          downloadBytesPerSec: 4096,
        },
        1_000 + 65_000,
      ),
    ).toBe('AIOPS-MySQL  运行中  00:01:05  ↑2.0 KB/s ↓4.0 KB/s');
    expect(formatTrayTunnelLabel({ name: 'AIOPS-Redis', status: 'stopped' })).toBe('AIOPS-Redis  已停止');
    expect(formatTraySummaryLabel(2048, 4096)).toBe('汇总  ↑2.0 KB/s ↓4.0 KB/s');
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
    expect(tracker.rateOf(51090)).toEqual({ uploadBytesPerSec: 500, downloadBytesPerSec: 1000 });
  });
});
