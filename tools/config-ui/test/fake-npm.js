'use strict';

const { startFakeServer } = require('./fake-server');

const FUTURE = '2999-01-01 00:00:00';
const notFound = [404, { error: { code: 404, message: 'Not Found' } }];

// The part of the Nginx Proxy Manager 2.17.1 API that config-ui uses, with the answers of the real one.
async function startFakeNpm({ password }) {
  const npm = { password, proxyHosts: [], otherHosts: [], accessLists: [], certificates: [], failCertificate: '' };
  let nextId = 1;

  const collections = {
    'proxy-hosts': {
      list: () => npm.proxyHosts,
      create(body) {
        const taken = body.domain_names.find((name) => npm.proxyHosts.some((host) => host.domain_names.includes(name)));
        if (taken) return [400, { error: { code: 400, message: `${taken} is already in use` } }];
        const host = { ...body, id: nextId++, locations: body.locations.length ? body.locations : null };
        npm.proxyHosts.push(host);
        return [201, host];
      },
    },
    'redirection-hosts': { list: () => npm.otherHosts },
    'dead-hosts': { list: () => [] },
    'access-lists': {
      list: () => npm.accessLists,
      create(body) {
        const list = { ...body, id: nextId++ };
        npm.accessLists.push(list);
        return [201, list];
      },
    },
    certificates: {
      list: () => npm.certificates,
      create(body) {
        if (npm.failCertificate) return [400, { error: { code: 400, message: npm.failCertificate } }];
        const certificate = { ...body, id: nextId++, expires_on: FUTURE };
        npm.certificates.push(certificate);
        return [201, certificate];
      },
    },
  };

  function login(body) {
    if (npm.twoFactor) return [200, { requires_2fa: true, challenge_token: 'challenge' }];
    if (body.secret !== npm.password) return [400, { error: { code: 400, message: 'Invalid email or password' } }];
    return [200, { token: 'npm-session', expires: FUTURE }];
  }

  const server = await startFakeServer(({ method, path, body, headers }) => {
    if (path === '/tokens') return login(body);
    if (headers.authorization !== 'Bearer npm-session') return [401, { error: { code: 401, message: 'no session' } }];
    const [, , name, id] = path.split('/');
    const collection = collections[name];
    if (!id) return method === 'GET' ? [200, collection.list()] : collection.create(body);
    const item = collection.list().find((entry) => entry.id === Number(id));
    if (!item) return notFound;
    if (method === 'PUT') Object.assign(item, body);
    return [200, item];
  });

  return Object.assign(npm, {
    server,
    host: (domain) => npm.proxyHosts.find((entry) => entry.domain_names.includes(domain)),
    remove: (domain) => {
      npm.proxyHosts = npm.proxyHosts.filter((entry) => !entry.domain_names.includes(domain));
    },
  });
}

module.exports = { startFakeNpm };
