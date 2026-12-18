const fingerprintToken = /(?:^|\s)(SHA256:[A-Za-z0-9+/]+={0,2})(?=\s|$)/g;

/**
 * The SHA-256 fingerprint in what the operator pasted: the bare `SHA256:…`, the shown form with its key type
 * (`ECDSA SHA256:…`) or an `ssh-keygen -lf` line. Anything else, including two fingerprints, is returned trimmed so it
 * cannot match.
 */
export function reviewedFingerprint(input: string): string {
  const trimmed = input.trim();
  const tokens = [...trimmed.matchAll(fingerprintToken)].map((match) => match[1]);
  return tokens.length === 1 ? tokens[0] : trimmed;
}
