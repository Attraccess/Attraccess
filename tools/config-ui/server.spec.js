'use strict';

const http = require('http');
const fs = require('fs');
jest.mock('http', () => ({ createServer: jest.fn() }));
jest.mock('fs', () => ({ readFileSync: jest.fn(() => '<html>Config UI</html>') }));
jest.mock('./modules/dnsmasq', () => ({ id: 'dnsmasq', label: 'DNS', init: jest.fn(), handleRequest: jest.fn() }));
jest.mock('./modules/prometheus', () => ({
  id: 'prometheus',
  label: 'Metrics',
  init: jest.fn(),
  handleRequest: jest.fn(),
}));
jest.mock('./modules/hetzner', () => ({ id: 'hetzner', label: 'Hetzner', init: jest.fn(), handleRequest: jest.fn() }));
jest.mock('./modules/proxy', () => ({ id: 'proxy', label: 'Proxy', init: jest.fn(), handleRequest: jest.fn() }));

const dns = require('./modules/dnsmasq');
let listener;
const savedEnvironment = { ...process.env };
const auth = (user = 'admin', password = 'test-config-password') =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

beforeAll(() => {
  process.env.CONFIG_UI_PASSWORD = 'test-config-password';
  delete process.env.CONFIG_UI_USERNAME;
  http.createServer.mockImplementation((handler) => {
    listener = handler;
    return { listen: jest.fn(), close: jest.fn() };
  });
  jest.spyOn(process, 'on').mockReturnValue(process);
  require('./server');
});
afterAll(() => {
  process.env = savedEnvironment;
  jest.restoreAllMocks();
});
beforeEach(() => {
  process.env.CONFIG_UI_PASSWORD = 'test-config-password';
  delete process.env.CONFIG_UI_USERNAME;
  dns.handleRequest.mockReset();
});

function request(url, authorization = auth(), method = 'GET') {
  return new Promise((resolve) => {
    const res = {
      writeHead: jest.fn(),
      end: jest.fn((body) =>
        resolve({ status: res.writeHead.mock.calls[0][0], body, headers: res.writeHead.mock.calls[0][1] }),
      ),
    };
    listener({ url, method, headers: { authorization } }, res);
  });
}

test.each([undefined, '', 'Bearer token', auth('other'), auth('admin', 'wrong')])(
  'rejects invalid credentials %s',
  async (header) => {
    const response = await request('/', header === undefined ? '' : header);
    expect(response.status).toBe(401);
    expect(response.headers['WWW-Authenticate']).toContain('Basic');
  },
);
test('rejects authentication when no password is configured', async () => {
  delete process.env.CONFIG_UI_PASSWORD;
  expect((await request('/')).status).toBe(401);
});
test('honors a configured username and serves the UI', async () => {
  process.env.CONFIG_UI_USERNAME = 'operator';
  expect((await request('/', auth('operator'))).body).toContain('Config UI');
});
test('accepts a password with colons, and all of it', async () => {
  process.env.CONFIG_UI_PASSWORD = 'one:two:three';
  expect((await request('/', auth('admin', 'one:two:three'))).status).toBe(200);
  expect((await request('/', auth('admin', 'one'))).status).toBe(401);
  expect((await request('/', `Basic ${Buffer.from('admin').toString('base64')}`)).status).toBe(401);
});
test('reports missing UI assets', async () => {
  fs.readFileSync.mockImplementationOnce(() => {
    throw new Error('missing');
  });
  expect((await request('/')).status).toBe(500);
});
test.each([
  ['/style.css', 'text/css; charset=utf-8'],
  ['/controls.css', 'text/css; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/dns.js', 'text/javascript; charset=utf-8'],
  ['/prometheus.js', 'text/javascript; charset=utf-8'],
  ['/domain.js', 'text/javascript; charset=utf-8'],
])('serves authenticated asset %s with its content type', async (url, contentType) => {
  expect((await request(url, '')).status).toBe(401);
  const response = await request(`${url}?fresh=1`);
  expect(response.status).toBe(200);
  expect(response.headers['Content-Type']).toBe(contentType);
  expect(fs.readFileSync).toHaveBeenLastCalledWith(expect.stringContaining(`/public${url}`), 'utf-8');
});
test.each(['/server.js', '/modules/dnsmasq.js', '/../server.js', '/%2e%2e/server.js'])(
  'keeps non-public file %s outside the asset whitelist',
  async (url) => {
    const reads = fs.readFileSync.mock.calls.length;
    expect((await request(url)).status).toBe(404);
    expect(fs.readFileSync.mock.calls.length).toBe(reads);
  },
);
test('lists registered modules', async () => {
  const response = await request('/api/modules?fresh=1');
  expect(JSON.parse(response.body)).toEqual([
    { id: 'dnsmasq', label: 'DNS' },
    { id: 'prometheus', label: 'Metrics' },
    { id: 'hetzner', label: 'Hetzner' },
    { id: 'proxy', label: 'Proxy' },
  ]);
});
test.each(['/unknown', '/api/unknown/dnsmasq', '/api/modules/missing', '/api/modules/dnsmasq/unknown'])(
  'returns 404 for %s',
  async (url) => {
    expect((await request(url)).status).toBe(404);
  },
);
test('delegates module routes and preserves the method and path', async () => {
  dns.handleRequest.mockImplementation(async (method, pathname, parts, req, res, helpers) => {
    expect([method, pathname, parts]).toEqual(['POST', '/records', ['records']]);
    helpers.sendJson(res, 201, { id: 'record' });
    return true;
  });
  expect((await request('/api/modules/dnsmasq/records', auth(), 'POST')).status).toBe(201);
});
test('returns an internal error for rejected module requests', async () => {
  dns.handleRequest.mockRejectedValue(new Error('storage unavailable'));
  expect((await request('/api/modules/dnsmasq/records')).status).toBe(500);
});
