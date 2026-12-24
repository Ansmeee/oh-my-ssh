import { describe, expect, it } from 'vitest';
import { ProcessManager } from '../../src/main/engine/process/process-manager';

describe('ProcessManager', () => {
  it('starts, rejects duplicate ids, and reclaims the child', async () => {
    const manager = new ProcessManager();
    const child = manager.start('p1', process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    expect(child.child.pid).toBeGreaterThan(0);
    expect(() => manager.start('p1', process.execPath, ['-e', 'setInterval(() => {}, 1000)'])).toThrow(/already exists/);
    await manager.stop('p1');
    expect(manager.get('p1')).toBeUndefined();
    expect(child.child.exitCode !== null || child.child.signalCode !== null).toBe(true);
  });

  it('stopAll reclaims remaining children', async () => {
    const manager = new ProcessManager();
    manager.start('a', process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    manager.start('b', process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    await manager.stopAll();
    expect(manager.list()).toHaveLength(0);
  });
});
