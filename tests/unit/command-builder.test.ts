import { describe, expect, it } from 'vitest';
import {
  buildForwardArgs,
  buildSshCommand,
  forwardHost,
} from '../../src/main/engine/ssh/command-builder';
import type { HostConfig, TunnelConfig } from '../../src/shared/types';

const host: HostConfig = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'demo',
  host: 'example.com',
  port: 22,
  username: 'alice',
  authType: 'private_key',
  privateKeyPath: '/home/alice/.ssh/id_ed25519',
  createdAt: 1,
  updatedAt: 1,
};

function tunnel(partial: Partial<TunnelConfig> & Pick<TunnelConfig, 'type'>): TunnelConfig {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    hostId: host.id,
    name: 't',
    localHost: '127.0.0.1',
    localPort: 13306,
    remoteHost: 'db.internal',
    remotePort: 3306,
    autoReconnect: false,
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

describe('SshCommandBuilder', () => {
  it('builds local forward args without shell concatenation', () => {
    const command = buildSshCommand('/usr/bin/ssh', host, tunnel({ type: 'local' }), '/tmp/known_hosts');
    expect(command.executable).toBe('/usr/bin/ssh');
    expect(command.args).toContain('-N');
    expect(command.args).toContain('-L');
    expect(command.args).toContain('127.0.0.1:13306:db.internal:3306');
    expect(command.args).toContain('StrictHostKeyChecking=yes');
    expect(command.args).toContain('ConnectTimeout=30');
    expect(command.args).toContain('ServerAliveInterval=60');
    expect(command.args).toContain('ServerAliveCountMax=6');
    expect(command.args).toContain('BatchMode=yes');
    expect(command.args.at(-1)).toBe('alice@example.com');
    expect(command.args.join(' ')).not.toContain(';');
  });

  it('builds remote and dynamic forwards', () => {
    expect(buildForwardArgs(tunnel({ type: 'remote', remoteHost: '127.0.0.1', remotePort: 18080 }))).toEqual([
      '-R',
      '127.0.0.1:18080:127.0.0.1:13306',
    ]);
    expect(buildForwardArgs(tunnel({ type: 'dynamic', localPort: 1080, remoteHost: undefined, remotePort: undefined }))).toEqual([
      '-D',
      '127.0.0.1:1080',
    ]);
  });

  it('wraps IPv6 hosts in brackets', () => {
    expect(forwardHost('::1')).toBe('[::1]');
    const command = buildSshCommand(
      'ssh',
      { ...host, host: '2001:db8::1' },
      tunnel({ type: 'local', localHost: '::1', remoteHost: '2001:db8::2' }),
      '/tmp/known_hosts',
    );
    expect(command.args).toContain('[::1]:13306:[2001:db8::2]:3306');
    expect(command.args.at(-1)).toBe('alice@2001:db8::1');
    expect(command.args).toContain('-i');
    expect(command.args).toContain('/home/alice/.ssh/id_ed25519');
  });

  it('builds password auth args without a private key', () => {
    const command = buildSshCommand(
      '/usr/bin/ssh',
      { ...host, authType: 'password', privateKeyPath: undefined },
      tunnel({ type: 'local' }),
      '/tmp/known_hosts',
    );
    expect(command.args).toContain('PasswordAuthentication=yes');
    expect(command.args).toContain('PubkeyAuthentication=no');
    expect(command.args).toContain('BatchMode=no');
    expect(command.args).not.toContain('BatchMode=yes');
    expect(command.args).not.toContain('-i');
    expect(command.args).not.toContain('PasswordAuthentication=no');
  });

  it('keeps BatchMode for private keys and disables it when a passphrase is stored', () => {
    const withoutPassphrase = buildSshCommand('/usr/bin/ssh', host, tunnel({ type: 'local' }), '/tmp/known_hosts');
    expect(withoutPassphrase.args).toContain('BatchMode=yes');

    const withPassphrase = buildSshCommand(
      '/usr/bin/ssh',
      { ...host, hasSecret: true },
      tunnel({ type: 'local' }),
      '/tmp/known_hosts',
    );
    expect(withPassphrase.args).toContain('BatchMode=no');
    expect(withPassphrase.args).not.toContain('BatchMode=yes');
  });
});
