import { expect, it } from 'vitest';
import { reviewedFingerprint } from './reviewedFingerprint';

const fingerprint = 'SHA256:A9PlEIgFlf8Xzp8AngzTy95WaP3Ge0qXhkNmoaKCx8Y';

it.each([
  ['the bare fingerprint', fingerprint],
  ['the shown form with its key type', `ECDSA ${fingerprint}`],
  ['surrounding whitespace', `  Ed25519 ${fingerprint}\n`],
  ['an ssh-keygen -lf line', `521 ${fingerprint} 192.168.224.20 (ECDSA)`],
])('reads the fingerprint from %s', (_, input) => {
  expect(reviewedFingerprint(input)).toBe(fingerprint);
});

it.each([
  ['a fingerprint glued to other text', `x${fingerprint}`],
  ['two fingerprints', `${fingerprint} SHA256:other`],
  ['no fingerprint', 'ECDSA'],
])('does not guess from %s', (_, input) => {
  expect(reviewedFingerprint(input)).not.toBe(fingerprint);
});
