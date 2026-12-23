import type { ConfigService } from '@nestjs/config';
import {
  createMainSecret,
  deriveKey,
  LABELS,
  mainSecretDirectory,
  readMainSecret,
} from '../../scripts/lib/main-secret.mjs';
import type { AppConfigType } from '../config/app.config';

let ephemeral: string | null = null;

/** For a build step without a database (the Swagger export): keys exist, nothing is stored. */
export function useEphemeralMainSecret(): void {
  ephemeral = createMainSecret();
}

/**
 * The main secret of this installation, or an empty string before the startup has created it. Only the application
 * configuration calls this; everything else reads it from there.
 */
export function loadMainSecret(): string {
  return ephemeral ?? readMainSecret(mainSecretDirectory()) ?? '';
}

/** The main secret of the running application. Never log it or anything derived from it. */
export function mainSecretOf(config: ConfigService): string {
  const secret = config.get<AppConfigType>('app')?.MAIN_SECRET;
  if (!secret) throw new Error('The main secret is not loaded');
  return secret;
}

/** Signs the short-lived sign-in cookies (SAML session, OIDC state). */
export function cookieSigningSecret(mainSecret: string): string {
  return deriveKey(mainSecret, LABELS.cookies).toString('base64url');
}
