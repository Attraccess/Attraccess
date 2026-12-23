'use strict';

const { requestJson } = require('./http-json');

const DEFAULT_API_URL = 'https://api.hetzner.cloud/v1';
const ACTION_TIMEOUT_MS = 60_000;

const TOKEN_HINT =
  'Hetzner rejected HETZNER_API_TOKEN. Create an API token with read and write access in the Hetzner Console ' +
  '(console.hetzner.com), in the project that holds the DNS zone. Tokens of the old DNS Console do not work.';

class HetznerApiError extends Error {
  constructor(status, error) {
    const code = error?.code || '';
    // The API also answers 403 for maintenance and for project limits.
    const rejected = status === 401 || (status === 403 && !['maintenance', 'resource_limit_exceeded'].includes(code));
    super(rejected ? TOKEN_HINT : `Hetzner API error ${status}${code ? ` (${code})` : ''}: ${error?.message || ''}`);
    this.status = status;
    this.tokenRejected = rejected;
  }
}

function createHetznerClient({ token, baseUrl = process.env.HETZNER_API_URL || DEFAULT_API_URL, pollMs = 1000 }) {
  async function request(method, path, body) {
    const headers = { Authorization: `Bearer ${token}` };
    const response = await requestJson(`${baseUrl}${path}`, { method, headers, body });
    if (response.status < 200 || response.status > 299)
      throw new HetznerApiError(response.status, response.body?.error);
    return response.body || {};
  }

  // Changes are asynchronous: the API answers with an action that is finished later.
  async function change(path, body) {
    let { action } = await request('POST', path, body);
    const deadline = Date.now() + ACTION_TIMEOUT_MS;
    while (action?.status === 'running') {
      if (Date.now() > deadline) throw new Error('Hetzner did not finish the DNS change within one minute');
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      ({ action } = await request('GET', `/zones/actions/${action.id}`));
    }
    if (action?.status === 'error') {
      throw new Error(`Hetzner could not apply the DNS change: ${action.error?.message || 'unknown error'}`);
    }
  }

  const recordSetPath = (zoneId, name) => `/zones/${zoneId}/rrsets/${encodeURIComponent(name)}/A`;

  return {
    async listZones() {
      const zones = [];
      let page = 1;
      while (page) {
        const body = await request('GET', `/zones?per_page=50&page=${page}`);
        zones.push(...(body.zones || []));
        const next = body.meta?.pagination?.next_page;
        page = next > page ? next : null;
      }
      return zones;
    },

    async getARecordSet(zoneId, name) {
      try {
        return (await request('GET', recordSetPath(zoneId, name))).rrset;
      } catch (error) {
        if (error.status === 404) return undefined;
        throw error;
      }
    },

    createARecordSet: (zoneId, name, ip, ttl) =>
      change(`/zones/${zoneId}/rrsets`, { name, type: 'A', ttl, records: [{ value: ip }] }),
    setARecord: (zoneId, name, ip) =>
      change(`${recordSetPath(zoneId, name)}/actions/set_records`, { records: [{ value: ip }] }),
    changeTtl: (zoneId, name, ttl) => change(`${recordSetPath(zoneId, name)}/actions/change_ttl`, { ttl }),
  };
}

function longestZone(zones, name) {
  return zones
    .filter((zone) => name === zone.name || name.endsWith(`.${zone.name}`))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

function normalizeName(rawName, zoneName) {
  if (!rawName || rawName === '@' || rawName === zoneName) return '@';
  const suffix = `.${zoneName}`;
  return rawName.endsWith(suffix) ? rawName.slice(0, -suffix.length) : rawName;
}

// Returns the zone a record belongs to and the record's name inside that zone ("@" for the zone itself).
function locateRecord(zones, recordName, baseDomain = '') {
  const name = recordName.replace(/^\*\./, '') || '@';
  let zone = longestZone(zones, name);
  if (!zone && !name.includes('.')) {
    // "@" or a single label says nothing about the zone.
    zone = longestZone(zones, baseDomain) || (zones.length === 1 ? zones[0] : undefined);
    if (!zone) {
      throw new Error(
        `HETZNER_RECORD_NAME "${name}" fits more than one zone or none. Set the full name, for example host.example.org.`,
      );
    }
  }
  if (!zone) {
    throw new Error(
      `no DNS zone for ${name} in the Hetzner project of HETZNER_API_TOKEN. Add the zone there, or use a token of the project that holds it.`,
    );
  }
  return { zone, label: normalizeName(name, zone.name) };
}

module.exports = { createHetznerClient, locateRecord, normalizeName };
