#!/usr/bin/env node
/* eslint-disable no-console -- Release gate diagnostics are intentional. */
// The companion installs only signed updates: without both public keys in the source, a release could not update it.
import { fileURLToPath } from 'node:url';
import { RELEASE_PUBLIC_KEYS } from '../../apps/companion/src/release-keys.ts';
import { releasePublicKey } from '../../apps/companion/src/update-signature.ts';

export function releaseKeyProblems(keys) {
  const problems = ['active', 'spare']
    .filter((name) => !releasePublicKey(keys[name]))
    .map((name) => `${name}: ${keys[name] === null ? 'not set yet' : 'not 32 bytes in base64url (43 characters)'}`);
  const bytes = (name) => Buffer.from(keys[name], 'base64url');
  if (!problems.length && bytes('active').equals(bytes('spare')))
    problems.push('active and spare must be different keys');
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = releaseKeyProblems(RELEASE_PUBLIC_KEYS);
  if (problems.length) {
    console.error(`apps/companion/src/release-keys.ts is incomplete:\n  ${problems.join('\n  ')}`);
    console.error('See CONTRIBUTING.md, "Companion release signature".');
    process.exitCode = 1;
  } else {
    console.log('Both companion release public keys are present.');
  }
}
