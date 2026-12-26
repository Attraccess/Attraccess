/**
 * Signs the companion installers of one release: writes `<dir>/companion-release.sig`, which the server passes to the
 * apps. The private key (PKCS8 PEM, Ed25519) comes from COMPANION_SIGNING_PRIVATE_KEY only, never from an argument.
 *
 *   node apps/companion/tools/sign-release.mjs [--dir=apps/companion/dist]
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE_PUBLIC_KEYS } from '../src/release-keys.ts';
import { canonicalJson, RELEASE_FORMAT, RELEASE_SIGNATURE_CONTEXT, verifyRelease } from '../src/update-signature.ts';
import releaseFiles from './release-files.json' with { type: 'json' };

export const SIGNATURE_FILE = 'companion-release.sig';
const KEY_VARIABLE = 'COMPANION_SIGNING_PRIVATE_KEY';

function signingKey(pem) {
  if (!pem) throw new Error(`${KEY_VARIABLE} is not set`);
  let key;
  try {
    key = createPrivateKey({ key: pem, format: 'pem' });
  } catch {
    // The cause could quote the value: say only what is expected.
    throw new Error(`${KEY_VARIABLE} is not a PKCS8 PEM private key`);
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(`${KEY_VARIABLE} is not an Ed25519 key`);
  return key;
}

export function describeFiles(directory) {
  return releaseFiles.map(({ platform, arch, filename }) => {
    const content = readFileSync(join(directory, filename));
    if (!content.length) throw new Error(`${filename} is empty`);
    return {
      platform,
      arch,
      filename,
      size: content.length,
      sha256: createHash('sha256').update(content).digest('hex'),
    };
  });
}

/** The token for `release`, checked against `publicKey`, the key the apps trust as active. */
export function signRelease(release, privateKey, publicKey) {
  const text = canonicalJson(release);
  const signature = sign(null, Buffer.from(`${RELEASE_SIGNATURE_CONTEXT}${text}`, 'utf8'), signingKey(privateKey));
  const token = `${Buffer.from(text, 'utf8').toString('base64url')}.${signature.toString('base64url')}`;
  const verified = verifyRelease(token, [publicKey]);
  if (!verified.ok) {
    throw new Error(
      verified.reason === 'no-keys'
        ? 'release-keys.ts has no valid active public key'
        : `The signed release does not verify against the active public key (${verified.reason})`,
    );
  }
  return token;
}

export function main(args = process.argv.slice(2), { env = process.env, publicKey = RELEASE_PUBLIC_KEYS.active } = {}) {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const directory = option('dir') ?? join(root, 'apps/companion/dist');
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const buildId = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const files = describeFiles(directory);
  const token = signRelease({ format: RELEASE_FORMAT, v: 1, version, buildId, files }, env[KEY_VARIABLE], publicKey);
  writeFileSync(join(directory, SIGNATURE_FILE), token);
  console.log(`Signed companion ${version} (${buildId}): ${files.map((file) => file.filename).join(', ')}`);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`Signing failed: ${error.message}`);
    process.exitCode = 1;
  }
}
