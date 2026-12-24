import { describe, expect, it } from 'vitest';
import { parseSshOutput } from '../../src/main/engine/ssh/readiness';

describe('parseSshOutput', () => {
  it('detects authentication and local listen feedback', () => {
    const parsed = parseSshOutput(`
Authenticated to 127.0.0.1 ([127.0.0.1]:22) using "publickey".
debug1: Local forwarding listening on 127.0.0.1 port 13306.
`);
    expect(parsed.authenticated).toBe(true);
    expect(parsed.localListening).toBe(true);
  });

  it('detects remote forward success', () => {
    const parsed = parseSshOutput('debug1: remote forward success for: listen 127.0.0.1:18080, connect 127.0.0.1:3306');
    expect(parsed.remoteReady).toBe(true);
  });

  it('detects host key failures', () => {
    expect(parseSshOutput('REMOTE HOST IDENTIFICATION HAS CHANGED!').hostKeyChanged).toBe(true);
    expect(parseSshOutput('Host key verification failed.').hostKeyUnknown).toBe(true);
  });
});
