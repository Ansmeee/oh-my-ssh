export type FailureKind =
  | 'network'
  | 'timeout'
  | 'auth'
  | 'host_key'
  | 'port_conflict'
  | 'user_stop'
  | 'unknown';

export const MAX_RECONNECT_ATTEMPTS = 8;

export function classifyFailure(message: string): FailureKind {
  const text = message.toLowerCase();
  if (
    text.includes('permission denied') ||
    text.includes('authentication failed') ||
    text.includes('no more authentication methods') ||
    text.includes('too many authentication failures')
  ) {
    return 'auth';
  }
  if (
    text.includes('remote host identification has changed') ||
    text.includes('host key verification failed') ||
    text.includes('offending') && text.includes('known_hosts')
  ) {
    return 'host_key';
  }
  if (
    text.includes('address already in use') ||
    text.includes('cannot listen to port') ||
    text.includes('port forwarding failed') && text.includes('bind')
  ) {
    return 'port_conflict';
  }
  if (text.includes('timed out') || text.includes('timeout') || text.includes('connection timed out')) {
    return 'timeout';
  }
  if (
    text.includes('connection refused') ||
    text.includes('network is unreachable') ||
    text.includes('no route to host') ||
    text.includes('connection reset') ||
    text.includes('broken pipe') ||
    text.includes('could not resolve hostname')
  ) {
    return 'network';
  }
  return 'unknown';
}

export function shouldRetry(kind: FailureKind): boolean {
  return kind === 'network' || kind === 'timeout' || kind === 'unknown';
}

export function reconnectDelayMs(retryCount: number, random: () => number = Math.random): number {
  const base = Math.min(2 ** retryCount * 1000, 60_000);
  const jitter = Math.floor(random() * 400);
  return base + jitter;
}
