import { Entry } from '@napi-rs/keyring';
import { AppError } from '../errors';
import { ErrorCodes } from '../../shared/constants/errors';

export interface CredentialStore {
  set(reference: string, secret: string): Promise<void>;
  get(reference: string): Promise<string | null>;
  delete(reference: string): Promise<void>;
}

const SERVICE = 'oh-my-ssh';

export class OsCredentialStore implements CredentialStore {
  async set(reference: string, secret: string): Promise<void> {
    try {
      const entry = new Entry(SERVICE, reference);
      entry.setPassword(secret);
    } catch (error) {
      throw new AppError(
        ErrorCodes.CREDENTIAL_STORE,
        `无法写入系统密钥库：${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  async get(reference: string): Promise<string | null> {
    try {
      const entry = new Entry(SERVICE, reference);
      return entry.getPassword();
    } catch {
      return null;
    }
  }

  async delete(reference: string): Promise<void> {
    try {
      const entry = new Entry(SERVICE, reference);
      entry.deletePassword();
    } catch {
      // already absent
    }
  }
}

export class MemoryCredentialStore implements CredentialStore {
  private readonly data = new Map<string, string>();

  async set(reference: string, secret: string): Promise<void> {
    this.data.set(reference, secret);
  }

  async get(reference: string): Promise<string | null> {
    return this.data.get(reference) ?? null;
  }

  async delete(reference: string): Promise<void> {
    this.data.delete(reference);
  }
}
