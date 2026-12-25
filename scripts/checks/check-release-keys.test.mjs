import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { releaseKeyProblems } from './check-release-keys.mjs';

const key = () => generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x;

test('both release public keys must be present, valid and different', () => {
  const [active, spare] = [key(), key()];
  assert.deepEqual(releaseKeyProblems({ active, spare }), []);
  assert.deepEqual(releaseKeyProblems({ active: null, spare: null }), ['active: not set yet', 'spare: not set yet']);
  assert.match(releaseKeyProblems({ active, spare: 'abc' })[0], /^spare: not 32 bytes/);
  assert.match(releaseKeyProblems({ active: `${active}=`, spare })[0], /^active: not 32 bytes/);
  assert.match(releaseKeyProblems({ active, spare: active })[0], /different keys/);
  // The last of 43 characters carries two unused bits: another spelling of the same 32 bytes is the same key.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const respelled = `${active.slice(0, -1)}${alphabet[alphabet.indexOf(active.at(-1)) ^ 1]}`;
  assert.match(releaseKeyProblems({ active, spare: respelled })[0], /different keys/);
});
