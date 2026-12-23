'use strict';

const { saveState } = require('./proxy-state');

// Addresses as seen from the Nginx Proxy Manager container.
const SERVICES = [
  { label: '', host: 'attraccess', port: 3000, websocket: true },
  { label: 'grafana', host: 'grafana', port: 3001, websocket: true },
  { label: 'config', host: 'host.docker.internal', port: 5380, hostsFile: true },
  { label: 'rabbitmq', host: 'rabbitmq', port: 15672, websocket: true },
  { label: 'proxy', host: '127.0.0.1', port: 81 },
  // These two have no login of their own.
  { label: 'zigbee', host: 'zigbee2mqtt', port: 8080, websocket: true, protected: true },
  { label: 'mail', host: 'mailpit', port: 8025, websocket: true, protected: true },
];

const domainOf = (service, baseDomain) => (service.label ? `${service.label}.${baseDomain}` : baseDomain);

function buildPayload(service, domain, accessListId) {
  const target = { forward_scheme: 'http', forward_host: service.host, forward_port: service.port };
  return {
    domain_names: [domain],
    ...target,
    access_list_id: service.protected ? accessListId : 0,
    certificate_id: 0,
    ssl_forced: false,
    http2_support: false,
    hsts_enabled: false,
    hsts_subdomains: false,
    trust_forwarded_proto: false,
    caching_enabled: false,
    block_exploits: false,
    allow_websocket_upgrade: Boolean(service.websocket),
    advanced_config: '',
    enabled: true,
    // nginx looks up a normal target through DNS on every request, which does not know the names in /etc/hosts
    // (extra_hosts). The target of a custom location is looked up with the system resolver, which does.
    locations: service.hostsFile ? [{ path: '/', ...target }] : [],
  };
}

function sameValue(actual, expected) {
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual ?? []) &&
      (actual ?? []).length === expected.length &&
      expected.every((item, index) => sameValue(actual[index], item))
    );
  }
  if (expected && typeof expected === 'object') {
    return Object.entries(expected).every(([key, value]) => sameValue(actual?.[key], value));
  }
  return actual === expected;
}

const isUnchanged = (host, payload) => sameValue(host, payload);

function covers(existing, domain) {
  const name = existing.toLowerCase();
  return name === domain || (name.startsWith('*.') && domain.endsWith(name.slice(1)));
}

const usesDomain = (host, domain) => (host.domain_names || []).some((name) => covers(name, domain));

function needsAccessList(state, baseDomain) {
  return SERVICES.some((service) => {
    const status = state.hosts[domainOf(service, baseDomain)]?.status;
    return service.protected && status !== 'created' && status !== 'existing';
  });
}

// A crash between creating a host and saving its id leaves the entry "pending": find the host again.
function adoptPending(entry, proxyHosts, domain) {
  if (entry?.status !== 'pending') return undefined;
  return proxyHosts.find((host) => host.domain_names?.[0] === domain && isUnchanged(host, entry.payload));
}

async function setUpHost({ client, state, log }, service, domain, accessListId, existing) {
  const own = adoptPending(state.hosts[domain], existing.proxyHosts, domain);
  if (own) {
    state.hosts[domain] = { ...state.hosts[domain], status: 'created', id: own.id };
  } else if ([...existing.proxyHosts, ...existing.otherHosts].some((host) => usesDomain(host, domain))) {
    state.hosts[domain] = { status: 'existing' };
    log(`${domain} is already set up in Nginx Proxy Manager; leaving it as it is`);
  } else if (service.protected && !accessListId) {
    return;
  } else {
    const payload = buildPayload(service, domain, accessListId);
    state.hosts[domain] = { status: 'pending', payload };
    saveState(state);
    const { id } = await client.createProxyHost(payload);
    state.hosts[domain] = { status: 'created', id, payload };
    log(`created proxy host ${domain}`);
  }
  saveState(state);
}

// Creates each missing host once. One failing host does not hold up the others.
async function setUpHosts(context, baseDomain, accessListId) {
  const { client, state } = context;
  const missing = SERVICES.filter((service) => {
    const status = state.hosts[domainOf(service, baseDomain)]?.status;
    return !status || status === 'pending';
  });
  if (missing.length === 0) return;

  const existing = { proxyHosts: await client.listProxyHosts(), otherHosts: await client.listOtherHosts() };
  let failure;
  for (const service of missing) {
    const domain = domainOf(service, baseDomain);
    try {
      await setUpHost(context, service, domain, accessListId, existing);
    } catch (error) {
      failure ||= new Error(`could not create proxy host ${domain}: ${error.message}`, { cause: error });
    }
  }
  if (failure) throw failure;
}

// Gives the certificate to our hosts once. Hosts the operator edited, and hosts that had it before, stay untouched.
async function attachCertificate({ client, state, log }, baseDomain, certificateId) {
  const waiting = SERVICES.map((service) => [
    domainOf(service, baseDomain),
    state.hosts[domainOf(service, baseDomain)],
  ]).filter(([, entry]) => entry?.status === 'created' && !entry.certificateId);
  if (waiting.length === 0) return;

  const hosts = new Map((await client.listProxyHosts()).map((host) => [host.id, host]));
  for (const [domain, entry] of waiting) {
    const host = hosts.get(entry.id);
    if (!host || !isUnchanged(host, entry.payload)) continue;
    await client.updateProxyHost(entry.id, { certificate_id: certificateId, ssl_forced: true, http2_support: true });
    entry.certificateId = certificateId;
    saveState(state);
    log(`${domain} now uses HTTPS`);
  }
}

// A host as this device left it: the certificate came after the host was created.
const asLeft = ({ payload, certificateId }) =>
  certificateId ? { ...payload, certificate_id: certificateId, ssl_forced: true, http2_support: true } : payload;

function statusOf(entry, host) {
  if (entry?.status !== 'created') return entry?.status || 'missing';
  if (!host) return 'deleted';
  return isUnchanged(host, asLeft(entry)) ? 'created' : 'changed';
}

// `liveHosts` are the proxy hosts at the last check: the operator may have changed or deleted ours.
function describeHosts(state, baseDomain, liveHosts) {
  return SERVICES.map((service) => {
    const domain = domainOf(service, baseDomain);
    const entry = state.hosts[domain];
    if (!liveHosts) return { domain, status: entry?.status || 'missing', https: Boolean(entry?.certificateId) };
    const host = liveHosts.find(({ id }) => id === entry?.id);
    return { domain, status: statusOf(entry, host), https: Boolean(host?.certificate_id) };
  });
}

module.exports = { setUpHosts, attachCertificate, describeHosts, needsAccessList };
