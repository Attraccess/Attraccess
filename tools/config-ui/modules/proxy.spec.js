const fs = require('fs');
const os = require('os');
const path = require('path');
const { startFakeNpm } = require('../test/fake-npm');
const { startFakeServer } = require('../test/fake-server');

const HOUR = 3_600_000;
const SECRETS = { admin: 'npm-admin-password', tools: 'tools-password-1', token: 'secret-hetzner-token' };
const DOMAINS = ['', 'grafana.', 'config.', 'rabbitmq.', 'proxy.', 'zigbee.', 'mail.'].map((name) => `${name}lab.test`);
const savedEnv = { ...process.env };
let directory, npm, hetznerApi, zones, logs, proxy, now;

const stateFile = () => path.join(directory, 'proxy.json');
const savedState = () => JSON.parse(fs.readFileSync(stateFile(), 'utf-8'));
const certificateRequests = () => npm.server.writes().filter(({ path: url }) => url === '/nginx/certificates');

// Starts config-ui's proxy module like a fresh container with the same /data.
function start(env = {}) {
  proxy?.shutdown();
  Object.assign(process.env, {
    ATTRACCESS_BASE_DOMAIN: 'lab.test',
    PROXY_ADMIN_EMAIL: 'admin@lab.test',
    PROXY_ADMIN_PASSWORD: SECRETS.admin,
    TOOLS_PASSWORD: SECRETS.tools,
    PROXY_API_URL: npm.server.url,
    HETZNER_API_URL: hetznerApi.url,
    PROXY_DATA_DIR: directory,
    ...env,
  });
  jest.resetModules();
  proxy = require('./proxy');
  return proxy.init();
}

async function status() {
  let result;
  const helpers = { sendJson: (_res, _code, data) => (result = data) };
  await proxy.handleRequest('GET', '/status', ['status'], null, null, helpers);
  return result;
}

beforeEach(async () => {
  for (const name of Object.keys(process.env)) if (/^(HETZNER_|PROXY_|TOOLS_)/.test(name)) delete process.env[name];
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'proxy-spec-'));
  logs = [];
  jest.spyOn(console, 'log').mockImplementation((line) => logs.push(line));
  now = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  npm = await startFakeNpm({ password: SECRETS.admin });
  zones = [{ id: 1, name: 'lab.test' }];
  hetznerApi = await startFakeServer(({ headers }) =>
    headers.authorization === `Bearer ${hetznerApi.accepted ?? SECRETS.token}`
      ? [200, { zones, meta: {} }]
      : [401, { error: {} }],
  );
});

afterEach(async () => {
  const visible = JSON.stringify([
    logs,
    await status(),
    fs.existsSync(stateFile()) && fs.readFileSync(stateFile(), 'utf-8'),
  ]);
  for (const secret of Object.values(SECRETS)) expect(visible).not.toContain(secret);
  proxy.shutdown();
  proxy = undefined;
  await Promise.all([npm.server.close(), hetznerApi.close()]);
  fs.rmSync(directory, { recursive: true, force: true });
  jest.restoreAllMocks();
  process.env = { ...savedEnv };
});

describe('proxy hosts', () => {
  it('creates every address once and nothing after a restart', async () => {
    await start();
    expect(npm.proxyHosts.map((host) => host.domain_names)).toEqual(DOMAINS.map((domain) => [domain]));
    expect(npm.host('lab.test')).toMatchObject({
      forward_host: 'attraccess',
      forward_port: 3000,
      allow_websocket_upgrade: true,
      access_list_id: 0,
      ssl_forced: false,
    });
    expect((await status()).hosts.every((host) => host.status === 'created' && !host.https)).toBe(true);
    const writes = npm.server.writes().length;
    await start();
    await proxy.runCycle();
    expect(npm.server.writes()).toHaveLength(writes);
    expect((await status()).lastError).toBeNull();
  });

  it('shows what the operator changed or deleted', async () => {
    await start();
    npm.remove('mail.lab.test');
    npm.host('grafana.lab.test').forward_port = 9;
    npm.host('proxy.lab.test').certificate_id = 77;
    await proxy.runCycle();
    const hosts = Object.fromEntries((await status()).hosts.map(({ domain, ...host }) => [domain, host]));
    expect(hosts['lab.test']).toEqual({ status: 'created', https: false });
    expect(hosts['mail.lab.test']).toEqual({ status: 'deleted', https: false });
    expect(hosts['grafana.lab.test']).toEqual({ status: 'changed', https: false });
    expect(hosts['proxy.lab.test']).toEqual({ status: 'changed', https: true });
  });

  it('reaches config-ui through a custom location, because its name is only in the hosts file', async () => {
    await start();
    expect(npm.host('config.lab.test').locations).toEqual([
      { path: '/', forward_scheme: 'http', forward_host: 'host.docker.internal', forward_port: 5380 },
    ]);
    expect(npm.host('grafana.lab.test').locations).toBeNull();
  });

  it('never brings back or changes a host the operator deleted or edited', async () => {
    await start();
    npm.remove('grafana.lab.test');
    npm.host('lab.test').forward_port = 4000;
    const writes = npm.server.writes().length;
    await start();
    expect(npm.server.writes()).toHaveLength(writes);
    expect(npm.host('grafana.lab.test')).toBeUndefined();
    expect(npm.host('lab.test').forward_port).toBe(4000);
  });

  it('leaves domains alone that any existing host uses, now and later', async () => {
    npm.proxyHosts.push(
      { id: 90, domain_names: ['www.lab.test', 'LAB.test'] },
      { id: 91, domain_names: ['*.mail.test'] },
    );
    npm.otherHosts.push({ id: 92, domain_names: ['grafana.lab.test'] });
    await start();
    expect(npm.proxyHosts.filter((host) => host.id < 90)).toHaveLength(5);
    npm.proxyHosts = npm.proxyHosts.filter((host) => host.id < 90);
    npm.otherHosts = [];
    await start();
    expect(npm.host('lab.test')).toBeUndefined();
    expect(savedState().hosts['lab.test']).toEqual({ status: 'existing' });
  });

  it('counts an existing wildcard host as covering the subdomains', async () => {
    npm.proxyHosts.push({ id: 90, domain_names: ['*.lab.test'] });
    await start();
    expect(npm.proxyHosts.map((host) => host.domain_names[0])).toEqual(['*.lab.test', 'lab.test']);
    expect(npm.accessLists).toHaveLength(1);
  });

  it('adds hosts for a new base domain and keeps the old ones', async () => {
    await start();
    await start({ ATTRACCESS_BASE_DOMAIN: 'new.test' });
    expect(npm.proxyHosts).toHaveLength(14);
    expect(npm.accessLists).toHaveLength(1);
    expect(npm.host('mail.new.test').access_list_id).toBe(npm.accessLists[0].id);
  });

  it('recognizes its own host after a crash between creating and remembering it', async () => {
    await start();
    const state = savedState();
    state.hosts['lab.test'] = { status: 'pending', payload: state.hosts['lab.test'].payload };
    fs.writeFileSync(stateFile(), JSON.stringify(state));
    await start();
    expect(savedState().hosts['lab.test']).toMatchObject({ status: 'created', id: npm.host('lab.test').id });
  });

  it('does nothing while its memory is damaged', async () => {
    fs.writeFileSync(stateFile(), '{"hosts":');
    await start();
    expect(npm.server.requests).toHaveLength(0);
    expect((await status()).lastError).toContain('damaged');
  });
});

describe('login', () => {
  it('keeps trying until the admin user exists', async () => {
    npm.password = 'not created yet';
    await start();
    expect((await status()).lastError).toContain('Invalid email or password');
    expect(await proxy.runCycle()).toBe(20_000);
    npm.password = SECRETS.admin;
    expect(await proxy.runCycle()).toBe(15 * 60_000);
    expect(npm.proxyHosts).toHaveLength(7);
    expect(logs.filter((line) => line.includes('Invalid email or password'))).toHaveLength(1);
  });

  it('survives an unreachable Nginx Proxy Manager and explains two-factor login', async () => {
    await start({ PROXY_API_URL: 'http://127.0.0.1:1' });
    expect((await status()).lastError).toContain('ECONNREFUSED');
    npm.twoFactor = true;
    await start();
    expect((await status()).lastError).toContain('two-factor');
  });

  it.each(['ATTRACCESS_BASE_DOMAIN', 'PROXY_ADMIN_EMAIL', 'PROXY_ADMIN_PASSWORD'])(
    'is off without %s',
    async (name) => {
      await start({ [name]: '' });
      expect(await status()).toEqual({ enabled: false });
      expect(npm.server.requests).toHaveLength(0);
    },
  );
});

describe('access list', () => {
  it('protects only Mailpit and Zigbee2MQTT', async () => {
    await start();
    const [list] = npm.accessLists;
    expect(list).toMatchObject({
      name: 'Attraccess tools',
      satisfy_any: false,
      pass_auth: false,
      items: [{ username: 'admin', password: SECRETS.tools }],
    });
    const guarded = npm.proxyHosts
      .filter((host) => host.access_list_id === list.id)
      .map((host) => host.domain_names[0]);
    expect(guarded).toEqual(['zigbee.lab.test', 'mail.lab.test']);
  });

  it('updates a changed password and keeps users the operator added', async () => {
    await start();
    npm.accessLists[0].items.push({ username: 'guest', password: '' });
    const before = npm.server.writes().length;
    await start({ TOOLS_PASSWORD: 'tools-password-2' });
    const writes = npm.server.writes().slice(before);
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toEqual({
      items: [
        { username: 'admin', password: 'tools-password-2' },
        { username: 'guest', password: '' },
      ],
    });
  });

  it('accepts that the operator removed the user or the whole list', async () => {
    await start();
    npm.accessLists[0].items = [{ username: 'guest', password: '' }];
    const before = npm.server.writes().length;
    await start({ TOOLS_PASSWORD: 'tools-password-2' });
    npm.accessLists = [];
    await start({ TOOLS_PASSWORD: 'tools-password-3' });
    expect(npm.server.writes()).toHaveLength(before);
  });

  it('does not publish the tools without a password', async () => {
    await start({ TOOLS_PASSWORD: '' });
    expect(npm.proxyHosts).toHaveLength(5);
    await start();
    expect(npm.proxyHosts).toHaveLength(7);
  });

  it('finds a list whose id was lost in a crash', async () => {
    await start();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...savedState(), accessList: { status: 'pending' } }));
    await start();
    expect(npm.accessLists).toHaveLength(1);
    expect(savedState().accessList).toMatchObject({ status: 'created', id: npm.accessLists[0].id });
  });
});

describe('certificate', () => {
  const withToken = { HETZNER_API_TOKEN: SECRETS.token };

  it.each(['', 'your-token'])('is never requested with the token "%s", and a hint is logged once', async (token) => {
    await start({ HETZNER_API_TOKEN: token });
    await proxy.runCycle();
    expect(certificateRequests()).toHaveLength(0);
    expect(logs.filter((line) => line.includes('by hand in Nginx Proxy Manager'))).toHaveLength(1);
    expect((await status()).certificate).toEqual({ status: 'manual' });
  });

  it('requests one wildcard certificate and gives it to the unedited hosts once', async () => {
    await start();
    npm.host('grafana.lab.test').forward_port = 9;
    npm.host('proxy.lab.test').certificate_id = 77;
    await start(withToken);
    expect(certificateRequests().map(({ body }) => body)).toEqual([
      {
        provider: 'letsencrypt',
        domain_names: ['lab.test', '*.lab.test'],
        meta: {
          dns_challenge: true,
          dns_provider: 'hetzner-cloud',
          dns_provider_credentials: `dns_hetzner_cloud_api_token = ${SECRETS.token}`,
          propagation_seconds: 60,
        },
      },
    ]);
    const { id } = npm.certificates[0];
    expect(npm.host('lab.test')).toMatchObject({ certificate_id: id, ssl_forced: true, http2_support: true });
    expect(npm.host('grafana.lab.test').certificate_id).toBe(0);
    expect(npm.host('proxy.lab.test').certificate_id).toBe(77);
    expect((await status()).certificate).toEqual({ status: 'issued', expiresOn: '2999-01-01T00:00:00.000Z' });
    expect((await status()).hosts[0]).toEqual({ domain: 'lab.test', status: 'created', https: true });

    npm.host('lab.test').certificate_id = 0;
    npm.host('lab.test').ssl_forced = false;
    await start(withToken);
    expect(npm.host('lab.test').certificate_id).toBe(0);
    npm.certificates = [];
    now += 48 * HOUR;
    await start(withToken);
    expect(certificateRequests()).toHaveLength(1);
    expect((await status()).certificate.status).toBe('deleted');
  });

  it('uses a certificate that already covers the domain', async () => {
    const names = ['lab.test', '*.lab.test'];
    npm.certificates.push({ id: 50, domain_names: names, expires_on: '2999-01-01 00:00:00' });
    await start(withToken);
    expect(certificateRequests()).toHaveLength(0);
    expect(npm.host('lab.test').certificate_id).toBe(50);
  });

  it('waits longer after each failure, also across restarts, with at most five requests a day', async () => {
    npm.failCertificate = `Certbot failed: 401 for ${SECRETS.token}`;
    const requestedAt = [];
    const begin = now;
    for (let hour = 0; hour <= 32; hour++) {
      now = begin + hour * HOUR;
      const before = certificateRequests().length;
      await start(withToken);
      if (certificateRequests().length > before) requestedAt.push(hour);
    }
    expect(requestedAt).toEqual([0, 1, 3, 7, 15, 24, 32]);
    expect(npm.proxyHosts).toHaveLength(7);
    const { certificate } = await status();
    expect(certificate).toMatchObject({ status: 'failed', error: expect.stringContaining('[hidden]') });
    npm.failCertificate = '';
    now += 24 * HOUR;
    await start(withToken);
    expect((await status()).certificate.status).toBe('issued');
    // Every hour restarts config-ui and hashes the stored fingerprints: slow on a busy machine.
  }, 30_000);

  it('asks again at once with another token, but never more than five times a day', async () => {
    npm.failCertificate = 'Certbot failed';
    await start(withToken);
    expect(logs.at(-1)).toContain('Certbot failed');
    await proxy.runCycle();
    expect(logs.at(-1)).toContain('but without a certificate; next attempt after');
    for (let token = 0; token < 6; token++) {
      hetznerApi.accepted = `another-token-${token}`;
      await start({ HETZNER_API_TOKEN: hetznerApi.accepted });
    }
    expect(certificateRequests()).toHaveLength(5);
    expect(fs.readFileSync(stateFile(), 'utf-8')).not.toContain('another-token');
  });

  it('does not use up a request when Hetzner rejects the token or has no such zone', async () => {
    await start({ HETZNER_API_TOKEN: 'wrong' });
    expect((await status()).lastError).toContain('Hetzner Console');
    zones = [{ id: 1, name: 'elsewhere.test' }];
    await start(withToken);
    expect((await status()).lastError).toContain('no DNS zone');
    expect(certificateRequests()).toHaveLength(0);
  });

  it('does not ask again while Nginx Proxy Manager still works on a request from before a restart', async () => {
    await start();
    const state = savedState();
    state.certificates['lab.test'] = { attempts: [new Date(now).toISOString()] };
    fs.writeFileSync(stateFile(), JSON.stringify(state));
    now += 10 * 60_000;
    await start(withToken);
    expect(certificateRequests()).toHaveLength(0);
    expect((await status()).certificate).toEqual({ status: 'requesting' });
    now += 2 * HOUR;
    await start(withToken);
    expect(certificateRequests()).toHaveLength(1);
  });
});
