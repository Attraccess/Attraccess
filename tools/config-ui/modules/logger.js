'use strict';

const MAX_LENGTH = 1200;

// Error texts can come from other services. Remove our secrets before a text is logged, stored or shown.
function redact(text, secrets) {
  let result = String(text);
  for (const secret of secrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    result = result.split(secret).join('[hidden]');
  }
  return result.replace(/\s+/g, ' ').slice(0, MAX_LENGTH);
}

function createLogger(prefix, secrets = []) {
  const seen = new Set();
  let lastChange = '';
  const clean = (message) => redact(message, secrets);
  const log = (message) => console.log(`[${prefix}] ${clean(message)}`);
  // Both are for retry loops: logOnce logs a text one time, logChange only when it differs from the text before.
  const logOnce = (message) => {
    if (!seen.has(message)) log(message);
    seen.add(message);
  };
  const logChange = (message) => {
    if (message !== lastChange) log(message);
    lastChange = message;
  };
  return { log, logOnce, logChange, clean };
}

module.exports = { createLogger, redact };
