import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConfigService } from '@nestjs/config';
import { normalizeRecoveryCode } from '../users-and-auth/auth/two-factor-recovery/recovery-code';
import { REVOKE_USER_SCRIPT } from '../users-and-auth/auth/session-store/valkey-session-scripts';
import { TokenHashService } from './token-hash.service';

/**
 * The server CLI (apps/api/scripts/recover-two-factor.mjs) carries its own copy of the recovery-code hash, the code
 * normalization and the Valkey revoke script, because it runs in the production image without TypeScript sources.
 * recover-two-factor.test.mjs asserts the CLI yields the same golden hash; this pins the API side to it and compares
 * the CLI's copies with the API's own.
 */
const GOLDEN_SECRET = 'golden-auth-session-secret-ATT-1471';
const GOLDEN_CODE = 'ABCDEFGHJK';
const GOLDEN_HASH = 'p8Nz19EGiwmPCATOmU7IbuAO6UVKveQuHIE6jd9sFYA';
const SCRIPT = resolve(__dirname, '../../scripts/recover-two-factor.mjs');

const hashService = (secret: string) =>
  new TokenHashService({ get: () => ({ AUTH_SESSION_SECRET: secret }) } as unknown as ConfigService);

/** Runs the CLI module in a plain Node child (never imported into Jest) and returns what `body` prints as JSON. */
const fromCli = <T>(body: string, args: string[] = []): T => {
  const program = `const m = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)});
const args = JSON.parse(process.env.CLI_ARGS);
process.stdout.write(JSON.stringify(${body}));`;
  // Arguments go through the environment: the CLI's main-module check reads process.argv[1] as a path.
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', program], {
    env: { PATH: process.env.PATH, CLI_ARGS: JSON.stringify(args) },
    encoding: 'utf8',
  });
  return JSON.parse(output) as T;
};

describe('recovery code hash shared with the server CLI', () => {
  it('hashes the golden code to the golden value', () => {
    expect(hashService(GOLDEN_SECRET).hashRecoveryCode(GOLDEN_CODE)).toBe(GOLDEN_HASH);
  });

  it('is keyed by the secret and kept apart from session tokens', () => {
    expect(hashService(`${GOLDEN_SECRET}x`).hashRecoveryCode(GOLDEN_CODE)).not.toBe(GOLDEN_HASH);
    expect(hashService(GOLDEN_SECRET).hashToken(GOLDEN_CODE)).not.toBe(GOLDEN_HASH);
  });

  it('matches the hash the CLI computes for the formatted code', () => {
    expect(fromCli<string>('m.hashRecoveryCode(args[0], args[1])', [GOLDEN_SECRET, 'abcde-fghjk'])).toBe(GOLDEN_HASH);
  });

  it('normalizes input exactly like the CLI', () => {
    const inputs = [
      'ABCDEFGHJK',
      'abcde-fghjk',
      ' ABCDE FGHJK ',
      'ab-cd-ef-gh-jk',
      'ABCDE\tFGHJK',
      'abcde fghjk',
      'ABCDE--FGHJK',
      'ABCDE_FGHJK',
      'ABCDE-FGHJ0',
      'ABCDE-FGHJ1',
      'ABCDE-FGHJKL',
      'ABCDE-FGHJ',
      'ıbcde-fghjk',
      '',
    ];
    expect(fromCli<(string | null)[]>('args.map((input) => m.normalizeCode(input))', inputs)).toEqual(
      inputs.map((input) => normalizeRecoveryCode(input)),
    );
  });

  it('ends Valkey sessions with the same script as the API', () => {
    expect(fromCli<string>('m.VALKEY_REVOKE_USER_SCRIPT')).toBe(REVOKE_USER_SCRIPT);
  });
});
