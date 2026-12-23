'use strict';

const crypto = require('crypto');

// Recognises a password or token later without storing it. Slow and salted, because an operator may have chosen a weak one.
function fingerprint(value, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(value, salt, 32).toString('hex')}`;
}

function matchesFingerprint(value, stored) {
  const [salt] = String(stored).split(':');
  return fingerprint(value, salt) === stored;
}

module.exports = { fingerprint, matchesFingerprint };
