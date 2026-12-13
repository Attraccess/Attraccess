import { ConfigService } from '@nestjs/config';
import { EncryptionService } from '../../../../encryption/encryption.service';
import { encryptorFor } from './encrypt';

const SECRET = ' a-secret-of-this-installation-0123456789 ';
const service = new EncryptionService(new ConfigService({ app: { AUTH_SESSION_SECRET: SECRET } }));

describe('what the migration encrypts', () => {
  it.each(['geheim', 'äöü 😀', 'x'.repeat(100_000)])('is read by the server', (text) => {
    const encrypted = encryptorFor(SECRET)(text);
    expect(service.isEncrypted(encrypted)).toBe(true);
    expect(service.decrypt(encrypted)).toBe(text);
  });

  it('stays readable, also when it was written long ago', () => {
    expect(service.decrypt('v1.Gzd-y9jw0x4qTtt4X7G8XqwLPUJGFu8fkeMTXPgpEJJQP8WwUSZlAWxEqdmzK6hWDB5Fypqyzro')).toBe(
      'written by the update to 2.1',
    );
  });
});
