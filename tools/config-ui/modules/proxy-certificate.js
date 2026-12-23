'use strict';

const { createHash } = require('crypto');
const { createHetznerClient, locateRecord } = require('./hetzner-client');
const { saveState } = require('./proxy-state');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Let's Encrypt limits failed requests, so wait 1, 2, 4 and then 8 hours, and stop at five requests a day.
const MAX_WAIT = 8 * HOUR;
const MAX_PER_DAY = 5;
const KEPT_ATTEMPTS = 10;
// Nginx Proxy Manager goes on with a request when config-ui restarts meanwhile.
const REQUEST_DURATION = 20 * 60_000;

function nextAttemptAt(attempts, newToken = false) {
  if (attempts.length === 0) return 0;
  const times = attempts.map((attempt) => Date.parse(attempt));
  // With another token the reason of the failure may be gone: only the daily limit counts then.
  const wait = newToken ? 0 : Math.min(HOUR * 2 ** (times.length - 1), MAX_WAIT);
  const dailyLimit = times.length >= MAX_PER_DAY ? times.at(-MAX_PER_DAY) + DAY : 0;
  return Math.max(times.at(-1) + wait, dailyLimit);
}

const expiry = (certificate) => Date.parse(`${certificate.expires_on.replace(' ', 'T')}Z`);

// A certificate that is still being requested is listed too, with the time of the request as its expiry date.
function findUsable(certificates, domain, now) {
  return certificates.find(
    (certificate) =>
      [domain, `*.${domain}`].every((name) => certificate.domain_names?.includes(name)) &&
      expiry(certificate) > now + DAY,
  );
}

// Tells a new token from the one of the last attempt without storing either.
const fingerprintOf = (token) => createHash('sha256').update(token).digest('hex').slice(0, 16);

async function request({ client, state, log }, domain, token, entry, now) {
  entry.attempts = [...entry.attempts, new Date(now).toISOString()].slice(-KEPT_ATTEMPTS);
  entry.token = fingerprintOf(token);
  saveState(state);
  log(`requesting a certificate for ${domain} and *.${domain} from Let's Encrypt; this can take a few minutes`);
  return client.createCertificate({
    provider: 'letsencrypt',
    domain_names: [domain, `*.${domain}`],
    meta: {
      dns_challenge: true,
      dns_provider: 'hetzner-cloud',
      dns_provider_credentials: `dns_hetzner_cloud_api_token = ${token}`,
      propagation_seconds: 60,
    },
  });
}

// Returns the id of the certificate for the domain and its subdomains, or undefined while there is none.
async function setUpCertificate(context, domain, token, now = Date.now()) {
  const { client, state } = context;
  const entry = (state.certificates[domain] ||= { attempts: [] });
  const certificates = await client.listCertificates();

  if (entry.id) {
    const own = certificates.find((certificate) => certificate.id === entry.id);
    entry.expiresOn = own ? new Date(expiry(own)).toISOString() : null;
    // Gone means the operator deleted it. Do not request another one.
    return own?.id;
  }

  let certificate = findUsable(certificates, domain, now);
  if (!certificate) {
    if (!token) return undefined;
    const last = entry.attempts.at(-1);
    if (last && !entry.lastError && now < Date.parse(last) + REQUEST_DURATION) return undefined;
    const newToken = Boolean(entry.token) && entry.token !== fingerprintOf(token);
    if (now < nextAttemptAt(entry.attempts, newToken)) return undefined;
    // Fails early on a wrong token or zone, without using up a request at Let's Encrypt.
    locateRecord(await createHetznerClient({ token }).listZones(), domain);
    delete entry.lastError;
    try {
      certificate = await request(context, domain, token, entry, now);
    } catch (error) {
      entry.lastError = context.clean(error.message);
      saveState(state);
      throw new Error(
        `could not get a certificate for ${domain} (details: /data/logs/letsencrypt.log in the proxy service): ${error.message}`,
        { cause: error },
      );
    }
    context.log(`got a certificate for ${domain} and *.${domain}`);
  }
  state.certificates[domain] = {
    attempts: entry.attempts,
    id: certificate.id,
    expiresOn: new Date(expiry(certificate)).toISOString(),
  };
  saveState(state);
  return certificate.id;
}

function describeCertificate(state, domain, token) {
  const entry = state.certificates[domain];
  if (entry?.id) return { status: entry.expiresOn ? 'issued' : 'deleted', expiresOn: entry.expiresOn };
  if (!token) return { status: 'manual' };
  const attempts = entry?.attempts || [];
  if (!entry?.lastError) return { status: attempts.length ? 'requesting' : 'waiting' };
  return { status: 'failed', nextAttempt: new Date(nextAttemptAt(attempts)).toISOString(), error: entry.lastError };
}

module.exports = { setUpCertificate, describeCertificate, nextAttemptAt };
