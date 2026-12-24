import { ConfigService } from '@nestjs/config';
import { sessionSecretKeyring } from '../../scripts/lib/main-secret.mjs';
import { EncryptionService } from '../encryption/encryption.service';

/** Encrypts as releases before the main secret did: with keys derived from AUTH_SESSION_SECRET. */
export function earlierEncryption(sessionSecret: string): EncryptionService {
  const service = new EncryptionService(new ConfigService({}));
  service['keyring'] = sessionSecretKeyring(sessionSecret);
  return service;
}
