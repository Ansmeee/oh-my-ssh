import { describe, expect, it } from 'vitest';
import { HostCreateSchema, TunnelCreateSchema } from '../../src/shared/schemas';

describe('schemas', () => {
  it('accepts valid host and rejects command-like values', () => {
    const host = HostCreateSchema.parse({
      name: 'lab',
      host: '10.0.0.8',
      port: 22,
      username: 'dev',
      authType: 'private_key',
      privateKeyPath: '/tmp/id_ed25519',
    });
    expect(host.port).toBe(22);
    expect(() =>
      HostCreateSchema.parse({
        name: 'bad',
        host: '-oProxyCommand=evil',
        port: 22,
        username: 'dev',
        authType: 'private_key',
        privateKeyPath: '/tmp/id_ed25519',
      }),
    ).toThrow();
    expect(() =>
      HostCreateSchema.parse({
        name: 'agent-host',
        host: '10.0.0.8',
        port: 22,
        username: 'dev',
        authType: 'agent',
      }),
    ).toThrow();
    expect(
      HostCreateSchema.parse({
        name: 'pwd',
        host: '10.0.0.8',
        port: 22,
        username: 'dev',
        authType: 'password',
        password: 'secret',
      }).authType,
    ).toBe('password');
    expect(() =>
      HostCreateSchema.parse({
        name: 'pwd-missing',
        host: '10.0.0.8',
        port: 22,
        username: 'dev',
        authType: 'password',
      }),
    ).toThrow();
  });

  it('validates tunnel modes', () => {
    expect(
      TunnelCreateSchema.parse({
        type: 'dynamic',
        name: 'socks',
        hostId: '11111111-1111-4111-8111-111111111111',
        localHost: '127.0.0.1',
        localPort: 1080,
        autoReconnect: false,
        enabled: true,
      }).type,
    ).toBe('dynamic');

    expect(() =>
      TunnelCreateSchema.parse({
        type: 'local',
        name: 'db',
        hostId: '11111111-1111-4111-8111-111111111111',
        localHost: '127.0.0.1',
        localPort: 13306,
        autoReconnect: false,
        enabled: true,
      }),
    ).toThrow();
  });
});
