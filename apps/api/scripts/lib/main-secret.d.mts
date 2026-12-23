export interface Keyring {
  readonly content: Buffer;
  plugin(pluginId: string): Buffer;
}
export interface PreviousSecret {
  readonly kind: 'session-secret' | 'main';
  readonly secret: string;
}
export class MainSecretError extends Error {}
export const MAIN_SECRET_FILE: string;
export const PREVIOUS_SECRETS_FILE: string;
export const TOKEN_VERSION: 'v1';
export const LABELS: {
  readonly encryption: string;
  readonly pluginEncryption: (pluginId: string) => string;
  readonly tokenHash: (context: string) => string;
  readonly cookies: string;
  readonly keyCheck: string;
};
export function mainSecretDirectory(env?: NodeJS.ProcessEnv, cwd?: string): string;
export function createMainSecret(): string;
export function readMainSecret(directory: string): string | null;
export function ensureMainSecret(directory: string, secret?: string): string;
export function replaceMainSecret(directory: string, secret: string): void;
export function writeSecretFile(directory: string, name: string, content: string): void;
export function readPreviousSecrets(directory: string): PreviousSecret[];
export function rememberPreviousSecret(directory: string, entry: PreviousSecret): void;
export function deriveKey(mainSecret: string, label: string, length?: number): Buffer;
export function keyCheckOf(mainSecret: string): string;
export function matchesKeyCheck(mainSecret: string, stored: string): boolean;
export function mainKeyring(mainSecret: string): Keyring;
export function sessionSecretKeyring(secret: string): Keyring;
export function keyringOf(entry: PreviousSecret): Keyring;
export function encryptToken(key: Buffer, plaintext: string): string;
export function decryptToken(key: Buffer, token: string): string;
