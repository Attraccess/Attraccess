'use strict';

const { requestJson } = require('./http-json');

const DEFAULT_API_URL = 'http://127.0.0.1:81/api';
// Nginx Proxy Manager installs the certbot plugin and waits for DNS before it answers a certificate request.
const CERTIFICATE_TIMEOUT_MS = 16 * 60_000;

class NpmApiError extends Error {
  constructor(status, message) {
    super(`Nginx Proxy Manager answered ${status}: ${message || 'no message'}`);
    this.status = status;
  }
}

function createNpmClient({ email, password, baseUrl = process.env.PROXY_API_URL || DEFAULT_API_URL }) {
  let token = '';

  async function request(method, path, body, timeoutMs) {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const response = await requestJson(`${baseUrl}${path}`, { method, headers, body, timeoutMs });
    if (response.status < 200 || response.status > 299) {
      throw new NpmApiError(response.status, response.body?.error?.message);
    }
    return response.body;
  }

  return {
    async login() {
      token = '';
      const body = await request('POST', '/tokens', { identity: email, secret: password });
      if (body?.requires_2fa) {
        throw new Error(
          'the Nginx Proxy Manager account uses two-factor login, so its hosts cannot be set up automatically',
        );
      }
      if (!body?.token) throw new Error('Nginx Proxy Manager is not ready yet');
      token = body.token;
    },
    listProxyHosts: () => request('GET', '/nginx/proxy-hosts'),
    async listOtherHosts() {
      const redirections = await request('GET', '/nginx/redirection-hosts');
      const dead = await request('GET', '/nginx/dead-hosts');
      return [...redirections, ...dead];
    },
    createProxyHost: (payload) => request('POST', '/nginx/proxy-hosts', payload),
    updateProxyHost: (id, changes) => request('PUT', `/nginx/proxy-hosts/${id}`, changes),
    listAccessLists: () => request('GET', '/nginx/access-lists'),
    async getAccessList(id) {
      try {
        return await request('GET', `/nginx/access-lists/${id}?expand=items`);
      } catch (error) {
        if (error.status === 404) return undefined;
        throw error;
      }
    },
    createAccessList: (payload) => request('POST', '/nginx/access-lists', payload),
    updateAccessList: (id, changes) => request('PUT', `/nginx/access-lists/${id}`, changes),
    listCertificates: () => request('GET', '/nginx/certificates'),
    createCertificate: (payload) => request('POST', '/nginx/certificates', payload, CERTIFICATE_TIMEOUT_MS),
  };
}

module.exports = { createNpmClient };
