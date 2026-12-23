// Runs public/domain.js with just enough of a page to collect the rows it shows.
function show({ proxy = { enabled: false }, hetzner = { enabled: false } }) {
  const tables = {};
  global.document = {
    createElement: () => {
      const node = {};
      node.append = (...cells) => (node.cells = cells);
      return node;
    },
    getElementById: (id) => ({
      replaceChildren: (...lines) => (tables[id] = lines.map((line) => line.cells.map((cell) => cell.textContent))),
    }),
  };
  global.request = (_method, url) => {
    const answer = url.includes('/proxy/') ? proxy : hetzner;
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  jest.spyOn(global, 'setInterval').mockReturnValue(0);
  jest.isolateModules(() => require('../public/domain.js'));
  return new Promise((resolve) => setImmediate(() => resolve(tables)));
}

afterEach(() => {
  jest.restoreAllMocks();
  delete global.document;
  delete global.request;
});

const proxyWith = (certificate) => ({
  enabled: true,
  hosts: [
    { domain: 'lab.test', status: 'created', https: true },
    { domain: 'grafana.lab.test', status: 'created', https: false },
    { domain: 'mail.lab.test', status: 'existing', https: false },
    { domain: 'zigbee.lab.test', status: 'missing', https: false },
  ],
  certificate,
  lastSuccess: null,
  lastError: 'NPM is away',
});

it('shows each address and the last error', async () => {
  const tables = await show({ proxy: proxyWith({ status: 'manual' }) });
  expect(tables['proxy-status']).toEqual([
    ['lab.test', 'Created, with HTTPS'],
    ['grafana.lab.test', 'Created, without HTTPS'],
    ['mail.lab.test', 'Was already set up'],
    ['zigbee.lab.test', 'Not created yet'],
    ['Certificate', 'Add one by hand in Nginx Proxy Manager'],
    ['Last successful check', 'Not yet'],
    ['Last error', 'NPM is away'],
  ]);
});

it.each([
  [{ status: 'issued', expiresOn: '2999-01-01T00:00:00Z' }, /^Valid until .*299[89]/],
  [{ status: 'deleted' }, /^Deleted/],
  [{ status: 'failed', error: 'No luck.', nextAttempt: '2999-01-01T00:00:00Z' }, /^No luck\. Next attempt: /],
  [{ status: 'requesting' }, /^Being requested$/],
  [{ status: 'waiting' }, /^Not requested yet$/],
])('describes the certificate state %j', async (certificate, text) => {
  const tables = await show({ proxy: proxyWith(certificate) });
  expect(tables['proxy-status'].find(([name]) => name === 'Certificate')[1]).toMatch(text);
});

it('shows the Hetzner state before and after the first update', async () => {
  const empty = { enabled: true, zone: null, names: [], ip: null, lastSuccess: null, lastError: 'no zone' };
  expect((await show({ hetzner: empty }))['hetzner-status']).toEqual([
    ['Zone', 'Not found yet'],
    ['Names', 'Not known yet'],
    ['Address', 'Not known yet'],
    ['Last successful update', 'Not yet'],
    ['Last error', 'no zone'],
  ]);
  const done = { ...empty, zone: 'lab.test', names: ['lab.test', '*.lab.test'], ip: '10.0.0.5', lastError: null };
  const rows = (await show({ hetzner: done }))['hetzner-status'].map(([, value]) => value);
  expect(rows).toEqual(['lab.test', 'lab.test, *.lab.test', '10.0.0.5', 'Not yet', 'None']);
});

it('says when a feature is off or config-ui cannot be reached', async () => {
  const off = await show({});
  expect(off['proxy-status'][0][1]).toMatch(/^Off/);
  expect(off['hetzner-status'][0][1]).toMatch(/^Off/);
  const broken = await show({ proxy: new Error('offline'), hetzner: new Error('offline') });
  expect(broken['proxy-status']).toEqual([['Status', 'Connection error']]);
});
