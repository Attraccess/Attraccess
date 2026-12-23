const os = require('os');
const { startFakeServer } = require('../test/fake-server');
const { locateRecord, normalizeName } = require('./hetzner-client');
const { getEnvNumber, getEnvSetting } = require('./env');
const { pickLanIPv4 } = require('./lan-address');

const TOKEN = 'secret-hetzner-token';
const savedEnv = { ...process.env };
let logs, server, zones, recordSets, action, hetzner;

function answer({ method, path, query, body, headers }) {
  if (headers.authorization !== `Bearer ${TOKEN}`) {
    return [401, { error: { code: 'unauthorized', message: `unable to authenticate ${headers.authorization}` } }];
  }
  if (path === '/zones') {
    const page = Number(query.get('page'));
    // One zone per page, so every lookup has to follow the pagination.
    const next = page < zones.length ? page + 1 : null;
    return [200, { zones: zones.slice(page - 1, page), meta: { pagination: { page, next_page: next } } }];
  }
  if (path.startsWith('/zones/actions/')) return [200, { action: { id: 1, status: 'success', error: null } }];
  const [, , zone, , name, , , command] = path.split('/');
  const key = `${zone}/${name || body.name}`;
  if (method === 'GET') {
    return recordSets[key] ? [200, { rrset: recordSets[key] }] : [404, { error: { code: 'not_found', message: '-' } }];
  }
  if (command === 'change_ttl') recordSets[key].ttl = body.ttl;
  else recordSets[key] = { ttl: body.ttl ?? recordSets[key].ttl, records: body.records };
  return [201, { action }];
}

function start(env = {}) {
  hetzner?.shutdown();
  Object.assign(process.env, {
    HETZNER_DNS_UPDATER_ENABLED: 'true',
    HETZNER_API_TOKEN: TOKEN,
    HETZNER_RECORD_NAME: 'lab.example.org',
    HETZNER_FORCE_IP: '192.168.1.5',
    HETZNER_API_URL: server.url,
    HETZNER_TTL: '120',
    ...env,
  });
  jest.resetModules();
  hetzner = require('./hetzner');
  return hetzner.init();
}

async function status() {
  let result;
  const helpers = { sendJson: (_res, code, data) => (result = { code, data }) };
  expect(await hetzner.handleRequest('GET', '/status', ['status'], null, null, helpers)).toBe(true);
  expect(result.code).toBe(200);
  return result.data;
}

beforeEach(async () => {
  for (const name of Object.keys(process.env)) if (/^(HETZNER_|ATTRACCESS_)/.test(name)) delete process.env[name];
  logs = [];
  jest.spyOn(console, 'log').mockImplementation((line) => logs.push(line));
  zones = [
    { id: 1, name: 'other.org' },
    { id: 2, name: 'example.org' },
  ];
  recordSets = {};
  action = { id: 1, status: 'success', error: null };
  server = await startFakeServer(answer);
});

afterEach(async () => {
  hetzner?.shutdown();
  hetzner = undefined;
  await server.close();
  jest.restoreAllMocks();
  process.env = { ...savedEnv };
});

describe('updating the records', () => {
  it('creates the record and its wildcard in the zone on the second page', async () => {
    await start();
    expect(recordSets).toEqual({
      '2/lab': { ttl: 120, records: [{ value: '192.168.1.5' }] },
      '2/*.lab': { ttl: 120, records: [{ value: '192.168.1.5' }] },
    });
    expect(await status()).toEqual({
      enabled: true,
      zone: 'example.org',
      names: ['lab.example.org', '*.lab.example.org'],
      ip: '192.168.1.5',
      lastSuccess: expect.any(String),
      lastError: null,
    });
  });

  it('changes a different address and TTL, and writes nothing when all is up to date', async () => {
    recordSets['2/lab'] = { ttl: 300, records: [{ value: '192.168.1.4' }] };
    recordSets['2/*.lab'] = { ttl: 120, records: [{ value: '192.168.1.5' }] };
    await start();
    expect(server.writes().map(({ path }) => path)).toEqual([
      '/zones/2/rrsets/lab/A/actions/set_records',
      '/zones/2/rrsets/lab/A/actions/change_ttl',
    ]);
    expect(recordSets['2/lab']).toEqual({ ttl: 120, records: [{ value: '192.168.1.5' }] });
    await hetzner.runCycle();
    expect(server.writes()).toHaveLength(2);
  });

  it('uses the base domain by default and "@" and "*" for the zone itself', async () => {
    await start({ HETZNER_RECORD_NAME: '', ATTRACCESS_BASE_DOMAIN: 'Example.org' });
    expect(Object.keys(recordSets)).toEqual(['2/@', '2/*']);
    expect((await status()).names).toEqual(['example.org', '*.example.org']);
  });

  it('waits for a running change', async () => {
    action = { id: 1, status: 'running', error: null };
    recordSets['2/*.lab'] = { ttl: 120, records: [{ value: '192.168.1.5' }] };
    await start();
    expect(server.requests.some(({ path }) => path === '/zones/actions/1')).toBe(true);
    expect((await status()).lastError).toBeNull();
  });

  it('still updates the wildcard when the first change fails', async () => {
    action = { id: 1, status: 'error', error: { code: 'action_failed', message: 'zone is locked' } };
    await start();
    expect(server.writes()).toHaveLength(2);
    expect((await status()).lastError).toContain('zone is locked');
  });

  it('keeps the TTL at the minimum Hetzner accepts', async () => {
    await start({ HETZNER_TTL: '5' });
    expect(recordSets['2/lab'].ttl).toBe(60);
  });
});

describe('problems', () => {
  it('explains a rejected token without showing it', async () => {
    await start({ HETZNER_API_TOKEN: 'old-console-token' });
    const { lastError, lastSuccess } = await status();
    expect(lastError).toMatch(/Hetzner Console.*read and write|read and write.*Hetzner Console/);
    expect(lastSuccess).toBeNull();
    expect(JSON.stringify([logs, lastError])).not.toContain('old-console-token');
  });

  it('reports a missing zone and an unreachable API', async () => {
    await start({ HETZNER_RECORD_NAME: 'lab.example.net' });
    expect((await status()).lastError).toContain('no DNS zone for lab.example.net');
    await start({ HETZNER_API_URL: 'http://127.0.0.1:1' });
    expect((await status()).lastError).toContain('ECONNREFUSED');
  });

  it.each(['your-token', ''])('treats the token "%s" as not set', async (token) => {
    await start({ HETZNER_API_TOKEN: token });
    expect((await status()).lastError).toBe('HETZNER_API_TOKEN is not set');
    expect(server.requests).toHaveLength(0);
  });

  it('tries again soon after a failure, then less often, but not with a refused token', async () => {
    await start({ HETZNER_API_URL: 'http://127.0.0.1:1' });
    expect(await hetzner.runCycle()).toBe(120_000);
    expect(await hetzner.runCycle()).toBe(240_000);
    process.env.HETZNER_API_URL = server.url;
    process.env.HETZNER_API_TOKEN = 'old-console-token';
    expect(await hetzner.runCycle()).toBe(900_000);
  });

  it('tries again soon while the device has no address', async () => {
    jest.spyOn(os, 'networkInterfaces').mockReturnValue({});
    await start({ HETZNER_FORCE_IP: '' });
    expect((await status()).lastError).toContain('LAN address');
    expect(await hetzner.runCycle()).toBe(60_000);
  });

  it('mentions an ignored zone id once and only when it is a real value', async () => {
    await start({ HETZNER_ZONE_ID: 'your-zone-id' });
    expect(logs.join()).not.toContain('HETZNER_ZONE_ID');
    await start({ HETZNER_ZONE_ID: 'abc123' });
    expect(logs.filter((line) => line.includes('HETZNER_ZONE_ID'))).toHaveLength(1);
  });

  it.each(['', 'false', 'FALSE'])('does nothing with HETZNER_DNS_UPDATER_ENABLED=%s', async (enabled) => {
    await start({ HETZNER_DNS_UPDATER_ENABLED: enabled });
    expect(server.requests).toHaveLength(0);
    expect((await status()).enabled).toBe(false);
    expect(await hetzner.handleRequest('POST', '/status', ['status'])).toBe(false);
  });
});

describe('locateRecord', () => {
  const list = ['example.org', 'lab.example.org', 'other.org'].map((name) => ({ name }));
  it.each([
    ['door.lab.example.org', 'lab.example.org', 'door'],
    ['lab.example.org', 'lab.example.org', '@'],
    ['*.door.example.org', 'example.org', 'door'],
    ['notexample.org', undefined, undefined],
  ])('finds the longest zone for %s', (name, zone, label) => {
    if (!zone) expect(() => locateRecord(list, name)).toThrow('no DNS zone');
    else expect(locateRecord(list, name)).toEqual({ zone: { name: zone }, label });
  });

  it('accepts a relative name only when the zone is clear', () => {
    expect(locateRecord([list[0]], 'door')).toEqual({ zone: list[0], label: 'door' });
    expect(locateRecord([list[0]], '@').label).toBe('@');
    expect(locateRecord(list, 'door', 'example.org').zone).toBe(list[0]);
    expect(() => locateRecord(list, 'door')).toThrow('Set the full name');
    expect(() => locateRecord([], '@')).toThrow('Set the full name');
  });
});

it('normalizes apex and fully qualified names while preserving relative labels', () => {
  for (const value of ['', '@', 'example.test']) expect(normalizeName(value, 'example.test')).toBe('@');
  expect(normalizeName('host.example.test', 'example.test')).toBe('host');
  expect(normalizeName('*.host.example.test', 'example.test')).toBe('*.host');
  expect(normalizeName('host', 'example.test')).toBe('host');
});

it('accepts positive numeric settings and falls back for absent or malformed values', () => {
  expect(getEnvNumber('HETZNER_TTL', 300)).toBe(300);
  for (const value of ['', 'invalid', '0', '-1', 'Infinity']) {
    process.env.HETZNER_TTL = value;
    expect(getEnvNumber('HETZNER_TTL', 300)).toBe(300);
  }
  process.env.HETZNER_TTL = '45.9';
  expect(getEnvNumber('HETZNER_TTL', 300)).toBe(45);
});

it('treats the example record name as not set', () => {
  process.env.HETZNER_RECORD_NAME = 'your-domain.record';
  expect(getEnvSetting('HETZNER_RECORD_NAME')).toBe('');
});

describe('pickLanIPv4', () => {
  const address = (value, extra) => [{ family: 'IPv4', internal: false, address: value, ...extra }];

  it('selects a usable LAN address and respects valid forced environment references', () => {
    jest.spyOn(os, 'networkInterfaces').mockReturnValue({
      absent: undefined,
      lo: address('127.0.0.1', { internal: true }),
      invalid: [...address('::1', { family: 'IPv6' }), ...address('169.254.0.2'), ...address('bad')],
      eth0: address('192.168.1.10'),
    });
    for (const forced of ['', 'not-an-ip', '${MISSING}', '$$UNRESOLVED']) {
      process.env.HETZNER_FORCE_IP = forced;
      expect(pickLanIPv4()).toBe('192.168.1.10');
    }
    process.env.HETZNER_TEST_IP = '10.0.0.5';
    for (const forced of ['10.0.0.5', '${HETZNER_TEST_IP}', '$HETZNER_TEST_IP']) {
      process.env.HETZNER_FORCE_IP = forced;
      expect(pickLanIPv4()).toBe('10.0.0.5');
    }
  });

  it('prefers a real interface over container bridges, which may come first', () => {
    const interfaces = { 'resin-dns': address('10.114.102.1'), balena0: address('10.114.101.1') };
    const spy = jest.spyOn(os, 'networkInterfaces').mockReturnValue({ ...interfaces, wlan0: address('192.168.1.11') });
    expect(pickLanIPv4()).toBe('192.168.1.11');
    spy.mockReturnValue(interfaces);
    expect(pickLanIPv4()).toBe('10.114.102.1');
    spy.mockReturnValue({});
    expect(pickLanIPv4()).toBe('');
  });
});
