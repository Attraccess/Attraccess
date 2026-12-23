'use strict';

const { getEnvSetting, normalizeDomain } = require('./env');
const { createLogger } = require('./logger');
const { createNpmClient } = require('./npm-client');
const { loadState } = require('./proxy-state');
const { setUpAccessList } = require('./proxy-access-list');
const { setUpHosts, attachCertificate, describeHosts, needsAccessList } = require('./proxy-hosts');
const { setUpCertificate, describeCertificate } = require('./proxy-certificate');

const INTERVAL_MS = 15 * 60_000;
const FIRST_RETRY_MS = 10_000;

let config = null;
let state = null;
let logger = createLogger('proxy');
let timer = null;
let failures = 0;
let lastSuccess = null;
let lastError = null;
let liveHosts = null;

function readConfig() {
  return {
    domain: normalizeDomain(getEnvSetting('ATTRACCESS_BASE_DOMAIN')),
    email: getEnvSetting('PROXY_ADMIN_EMAIL'),
    password: process.env.PROXY_ADMIN_PASSWORD || '',
    toolsPassword: process.env.TOOLS_PASSWORD || '',
    hetznerToken: getEnvSetting('HETZNER_API_TOKEN'),
  };
}

async function setUp() {
  state ||= loadState();
  const { domain, toolsPassword, hetznerToken } = config;
  const client = createNpmClient(config);
  const context = { client, state, log: logger.log, clean: logger.clean };
  try {
    await client.login();
  } catch (error) {
    throw new Error(`waiting for the Nginx Proxy Manager login: ${error.message}`, { cause: error });
  }

  let accessListId;
  const accessListNeeded = needsAccessList(state, domain);
  if (toolsPassword) accessListId = await setUpAccessList(context, toolsPassword, accessListNeeded);
  else if (accessListNeeded) logger.logOnce('TOOLS_PASSWORD is not set, so Mailpit and Zigbee2MQTT get no address');
  await setUpHosts(context, domain, accessListId);

  const certificateId = await setUpCertificate(context, domain, hetznerToken);
  if (certificateId) await attachCertificate(context, domain, certificateId);
  else if (!hetznerToken) {
    logger.logOnce(
      `the proxy hosts for ${domain} are set up without HTTPS. Add a certificate by hand in Nginx Proxy Manager, or set HETZNER_API_TOKEN when Hetzner hosts the DNS zone.`,
    );
  }
  liveHosts = await client.listProxyHosts();
}

// Returns the delay until the next run.
async function runCycle() {
  try {
    await setUp();
    const { status, nextAttempt } = describeCertificate(state, config.domain, config.hetznerToken);
    if (failures > 0) {
      logger.logChange(
        status === 'failed'
          ? `the proxy hosts are set up, but without a certificate; next attempt after ${nextAttempt}`
          : 'Nginx Proxy Manager is set up',
      );
    }
    failures = 0;
    lastSuccess = new Date().toISOString();
    lastError = null;
    return INTERVAL_MS;
  } catch (error) {
    lastError = logger.clean(error.message);
    logger.logChange(error.message);
    failures += 1;
    return Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), INTERVAL_MS);
  }
}

async function loop() {
  const delay = await runCycle();
  timer = setTimeout(loop, delay);
}

function describe() {
  if (!config) return { enabled: false };
  const known = state || { hosts: {}, certificates: {} };
  return {
    enabled: true,
    domain: config.domain,
    hosts: describeHosts(known, config.domain, liveHosts),
    certificate: describeCertificate(known, config.domain, config.hetznerToken),
    lastSuccess,
    lastError,
  };
}

const proxyModule = {
  id: 'proxy',
  label: 'Proxy',

  init() {
    const settings = readConfig();
    logger = createLogger('proxy', [settings.password, settings.toolsPassword, settings.hetznerToken]);
    if (!settings.domain || !settings.email || !settings.password) {
      logger.log('disabled (needs ATTRACCESS_BASE_DOMAIN, PROXY_ADMIN_EMAIL and PROXY_ADMIN_PASSWORD)');
      return undefined;
    }
    config = settings;
    return loop();
  },

  shutdown() {
    clearTimeout(timer);
  },

  async handleRequest(method, subPath, subParts, req, res, helpers) {
    if (method !== 'GET' || subPath !== '/status') return false;
    helpers.sendJson(res, 200, describe());
    return true;
  },
};

module.exports = proxyModule;
module.exports.runCycle = runCycle;
