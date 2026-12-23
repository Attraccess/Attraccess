import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint, matchesFingerprint } from './lib/fingerprint.mjs';

test('a fingerprint matches only its own value and is different every time', () => {
  const stored = fingerprint('old password');
  assert.ok(!stored.includes('old password'));
  assert.notEqual(stored, fingerprint('old password'));
  assert.equal(matchesFingerprint('old password', stored), true);
  assert.equal(matchesFingerprint('new password', stored), false);
});
