import { Entry } from '@napi-rs/keyring';
import type { HostRepository } from '../database/repositories';

const SERVICE = 'oh-my-ssh';

export function importLegacyKeychainSecrets(hosts: HostRepository): void {
  for (const host of hosts.list()) {
    if (hosts.getSecret(host.id)) continue;
    const reference = hosts.getCredentialRef(host.id);
    if (!reference) continue;
    try {
      const secret = new Entry(SERVICE, reference).getPassword();
      if (!secret) continue;
      hosts.setSecret(host.id, secret);
      try {
        new Entry(SERVICE, reference).deletePassword();
      } catch {
        // The database copy is enough even if the old keychain item remains.
      }
    } catch {
      // Leave the host unchanged so the user can re-save the password.
    }
  }
}
