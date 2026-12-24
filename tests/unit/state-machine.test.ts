import { describe, expect, it } from 'vitest';
import { canTransition, isBusy } from '../../src/main/engine/ssh/state-machine';
import { classifyFailure, reconnectDelayMs, shouldRetry } from '../../src/main/engine/reconnect/policy';

describe('state machine', () => {
  it('allows the documented transitions only', () => {
    expect(canTransition('stopped', 'starting')).toBe(true);
    expect(canTransition('starting', 'running')).toBe(true);
    expect(canTransition('starting', 'failed')).toBe(true);
    expect(canTransition('running', 'stopping')).toBe(true);
    expect(canTransition('running', 'failed')).toBe(true);
    expect(canTransition('stopping', 'stopped')).toBe(true);
    expect(canTransition('stopped', 'running')).toBe(false);
    expect(canTransition('running', 'starting')).toBe(false);
    expect(isBusy('starting')).toBe(true);
  });
});

describe('reconnect policy', () => {
  it('does not retry auth, host key, port conflict or user stop', () => {
    expect(shouldRetry(classifyFailure('Permission denied (publickey)'))).toBe(false);
    expect(shouldRetry(classifyFailure('REMOTE HOST IDENTIFICATION HAS CHANGED'))).toBe(false);
    expect(shouldRetry(classifyFailure('Address already in use'))).toBe(false);
    expect(shouldRetry('user_stop')).toBe(false);
    expect(shouldRetry(classifyFailure('Connection timed out'))).toBe(true);
  });

  it('uses exponential backoff with a 60s cap', () => {
    expect(reconnectDelayMs(1, () => 0)).toBe(2000);
    expect(reconnectDelayMs(10, () => 0)).toBe(60000);
  });
});
