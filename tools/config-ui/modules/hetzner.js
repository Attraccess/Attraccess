'use strict';

const { getEnvBoolean, getEnvNumber, getEnvSetting, normalizeDomain } = require('./env');
const { createLogger } = require('./logger');
const { createHetznerClient, locateRecord } = require('./hetzner-client');
const { pickLanIPv4 } = require('./lan-address');

const MIN_TTL = 60;
const RETRY_MS = 60_000;

const emptyStatus = () => ({
  enabled: false,
  zone: null,
  names: [],
  ip: null,
  lastSuccess: null,
  lastError: null,
});

let status = emptyStatus();
let logger = createLogger('hetzner');
let timer = null;
let failures = 0;

function readConfig() {
  const baseDomain = normalizeDomain(getEnvSetting('ATTRACCESS_BASE_DOMAIN'));
  return {
    token: getEnvSetting('HETZNER_API_TOKEN'),
    baseDomain,
    recordName: normalizeDomain(getEnvSetting('HETZNER_RECORD_NAME')) || baseDomain || '@',
    ttl: Math.max(MIN_TTL, getEnvNumber('HETZNER_TTL', 60)),
    intervalMs: getEnvNumber('HETZNER_INTERVAL_SECONDS', 900) * 1000,
  };
}

async function updateRecord(client, zone, name, ip, ttl) {
  const fullName = name === '@' ? zone.name : `${name}.${zone.name}`;
  const current = await client.getARecordSet(zone.id, name);
  if (!current) {
    await client.createARecordSet(zone.id, name, ip, ttl);
    logger.log(`created A record ${fullName} -> ${ip}`);
    return;
  }
  const values = (current.records || []).map((record) => record.value);
  if (values.length !== 1 || values[0] !== ip) {
    await client.setARecord(zone.id, name, ip);
    logger.log(`updated A record ${fullName}: ${values.join(', ')} -> ${ip}`);
  }
  if (current.ttl !== ttl) await client.changeTtl(zone.id, name, ttl);
}

async function updateRecords(config, ip) {
  const client = createHetznerClient({ token: config.token });
  const { zone, label } = locateRecord(await client.listZones(), config.recordName, config.baseDomain);
  const labels = label === '@' ? ['@', '*'] : [label, `*.${label}`];
  status.zone = zone.name;
  status.names = labels.map((name) => (name === '@' ? zone.name : `${name}.${zone.name}`));

  let failure;
  for (const name of labels) {
    try {
      await updateRecord(client, zone, name, ip, config.ttl);
    } catch (error) {
      if (error.tokenRejected) throw error;
      failure ||= error;
    }
  }
  if (failure) throw failure;
}

// Returns the delay until the next run.
async function runCycle(config = readConfig()) {
  try {
    if (!config.token) throw new Error('HETZNER_API_TOKEN is not set');
    const ip = pickLanIPv4(logger.logOnce);
    status.ip = ip || null;
    if (!ip) {
      status.lastError = 'could not find the LAN address of this device';
      logger.logChange(`${status.lastError}; trying again every minute`);
      return RETRY_MS;
    }
    await updateRecords(config, ip);
    status.lastSuccess = new Date().toISOString();
    status.lastError = null;
    failures = 0;
    logger.logChange(`DNS records of ${status.names[0]} are up to date (${ip})`);
  } catch (error) {
    status.lastError = logger.clean(error.message);
    logger.logChange(error.message);
    failures += 1;
    // After a power cut the router needs longer than this device. A refused token does not recover by itself.
    if (!error.tokenRejected) return Math.min(RETRY_MS * 2 ** (failures - 1), config.intervalMs);
  }
  return config.intervalMs;
}

async function loop(config) {
  const delay = await runCycle(config);
  timer = setTimeout(() => loop(config), delay);
}

const hetznerModule = {
  id: 'hetzner',
  label: 'Hetzner DNS',

  init() {
    const config = readConfig();
    logger = createLogger('hetzner', [config.token]);
    status = { ...emptyStatus(), enabled: getEnvBoolean('HETZNER_DNS_UPDATER_ENABLED', false) };
    if (!status.enabled) {
      logger.log('disabled (set HETZNER_DNS_UPDATER_ENABLED=true to enable)');
      return undefined;
    }
    if (getEnvSetting('HETZNER_ZONE_ID')) {
      logger.log('HETZNER_ZONE_ID is no longer needed and is ignored: the zone is found by its name');
    }
    return loop(config);
  },

  shutdown() {
    clearTimeout(timer);
  },

  async handleRequest(method, subPath, subParts, req, res, helpers) {
    if (method !== 'GET' || subPath !== '/status') return false;
    helpers.sendJson(res, 200, status);
    return true;
  },
};

module.exports = hetznerModule;
module.exports.runCycle = runCycle;
