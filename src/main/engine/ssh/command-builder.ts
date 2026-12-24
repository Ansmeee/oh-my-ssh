import type { HostConfig, TunnelConfig } from '../../../shared/types';
import {
  SSH_CONNECT_TIMEOUT_SEC,
  SSH_SERVER_ALIVE_COUNT_MAX,
  SSH_SERVER_ALIVE_INTERVAL_SEC,
} from '../../../shared/constants/timeouts';

export interface SshCommand {
  executable: string;
  args: string[];
}

export function forwardHost(host: string): string {
  if (host.includes(':') && !host.startsWith('[')) {
    return `[${host}]`;
  }
  return host;
}

export function quoteKnownHostsPath(filePath: string): string {
  if (/[\s"]/.test(filePath)) {
    return `"${filePath.replace(/"/g, '\\"')}"`;
  }
  return filePath;
}

function requireRemote(tunnel: TunnelConfig, message: string): { host: string; port: number } {
  if (!tunnel.remoteHost || !tunnel.remotePort) {
    throw new Error(message);
  }
  return { host: tunnel.remoteHost, port: tunnel.remotePort };
}

export function buildForwardArgs(tunnel: TunnelConfig): string[] {
  const local = forwardHost(tunnel.localHost);
  if (tunnel.type === 'local') {
    const remote = requireRemote(tunnel, 'Local 转发需要远程目标地址和端口');
    return ['-L', `${local}:${tunnel.localPort}:${forwardHost(remote.host)}:${remote.port}`];
  }
  if (tunnel.type === 'remote') {
    const remote = requireRemote(tunnel, 'Remote 转发需要远端监听地址和端口');
    return ['-R', `${forwardHost(remote.host)}:${remote.port}:${local}:${tunnel.localPort}`];
  }
  return ['-D', `${local}:${tunnel.localPort}`];
}

export function buildBaseSshArgs(options: {
  host: HostConfig;
  knownHostsPath: string;
  globalKnownHostsPath: string;
}): string[] {
  const { host, knownHostsPath, globalKnownHostsPath } = options;
  // OpenSSH BatchMode=yes disables password/passphrase prompts even when
  // SSH_ASKPASS_REQUIRE=force is set, so askpass never runs.
  const needsAskpass = host.authType === 'password' || Boolean(host.hasSecret);
  const args = [
    '-N',
    '-T',
    '-p',
    String(host.port),
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    `ServerAliveInterval=${SSH_SERVER_ALIVE_INTERVAL_SEC}`,
    '-o',
    `ServerAliveCountMax=${SSH_SERVER_ALIVE_COUNT_MAX}`,
    '-o',
    `ConnectTimeout=${SSH_CONNECT_TIMEOUT_SEC}`,
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    `UserKnownHostsFile=${quoteKnownHostsPath(knownHostsPath)}`,
    '-o',
    `GlobalKnownHostsFile=${quoteKnownHostsPath(globalKnownHostsPath)}`,
    '-o',
    needsAskpass ? 'BatchMode=no' : 'BatchMode=yes',
    '-o',
    'LogLevel=DEBUG1',
  ];

  if (host.authType === 'password') {
    args.push(
      '-o',
      'PasswordAuthentication=yes',
      '-o',
      'KbdInteractiveAuthentication=yes',
      '-o',
      'PubkeyAuthentication=no',
      '-o',
      'PreferredAuthentications=keyboard-interactive,password',
      '-o',
      'NumberOfPasswordPrompts=1',
    );
    return args;
  }

  if (!host.privateKeyPath) {
    throw new Error('私钥认证必须提供私钥路径');
  }
  args.push(
    '-o',
    'PasswordAuthentication=no',
    '-o',
    'KbdInteractiveAuthentication=no',
    '-o',
    'PreferredAuthentications=publickey',
    '-i',
    host.privateKeyPath,
    '-o',
    'IdentitiesOnly=yes',
  );

  return args;
}

export function buildSshCommand(
  executable: string,
  host: HostConfig,
  tunnel: TunnelConfig,
  knownHostsPath: string,
  globalKnownHostsPath = '/dev/null',
): SshCommand {
  const args = [
    ...buildBaseSshArgs({ host, knownHostsPath, globalKnownHostsPath }),
    ...buildForwardArgs(tunnel),
    `${host.username}@${host.host}`,
  ];
  return { executable, args };
}

export function buildTestConnectionCommand(
  executable: string,
  host: HostConfig,
  knownHostsPath: string,
  globalKnownHostsPath = '/dev/null',
): SshCommand {
  const args = [
    ...buildBaseSshArgs({ host, knownHostsPath, globalKnownHostsPath }).filter((item) => item !== '-N'),
    `${host.username}@${host.host}`,
    'true',
  ];
  return { executable, args };
}
