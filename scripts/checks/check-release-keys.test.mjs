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
});
