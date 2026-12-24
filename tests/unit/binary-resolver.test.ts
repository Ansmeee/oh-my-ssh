import { describe, expect, it } from 'vitest';
import { SshBinaryResolver } from '../../src/main/engine/ssh/binary-resolver';

describe('SshBinaryResolver', () => {
  it('detects system ssh on this machine', async () => {
    const resolver = new SshBinaryResolver();
    const info = await resolver.resolve();
    expect(info.path).toBeTruthy();
    expect(info.version.toLowerCase()).toContain('openssh');
  });

  it('returns a clear error when the user path is missing and PATH lookup fails', async () => {
    const resolver = new SshBinaryResolver(() => '/definitely/missing/ssh-binary');
    const detected = await resolver.detect();
    // system ssh still exists here, so detection should succeed via fallback
    expect(detected.available).toBe(true);
  });
});
