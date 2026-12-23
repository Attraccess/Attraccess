'use strict';

const os = require('os');

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|[01]?\d?\d)(\.(25[0-5]|2[0-4]\d|[01]?\d?\d)){3}$/;

// Bridges, tunnels and dummy interfaces of the container engine, balenaOS and VPN clients.
const VIRTUAL_INTERFACE = /^(docker|balena|br-|veth|resin-|supervisor|virbr|tun|tap|wg|tailscale|zt)/;

function isValidIPv4(ip) {
  return typeof ip === 'string' && IPV4_PATTERN.test(ip);
}

function expandEnvRefs(input) {
  if (typeof input !== 'string') return '';
  const value = (_, name) => process.env[name] ?? '';
  return input.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, value).replace(/\$(?!\$)([A-Za-z_][A-Za-z0-9_]*)/g, value);
}

function forcedAddress(log) {
  const forced = (process.env.HETZNER_FORCE_IP || '').trim();
  if (!forced) return '';
  const resolved = expandEnvRefs(forced);
  if (isValidIPv4(resolved)) return resolved;
  log(`HETZNER_FORCE_IP is not a valid IPv4 address (${resolved || 'empty'}); ignoring it`);
  return '';
}

function pickLanIPv4(log = () => {}) {
  const forced = forcedAddress(log);
  if (forced) return forced;

  const candidates = Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) =>
    (Array.isArray(addresses) ? addresses : [])
      .filter((entry) => entry.family === 'IPv4' && !entry.internal && isValidIPv4(entry.address))
      .filter((entry) => !entry.address.startsWith('169.254.'))
      .map((entry) => ({ name, address: entry.address })),
  );
  const physical = candidates.find(({ name }) => !VIRTUAL_INTERFACE.test(name));
  return (physical || candidates[0])?.address || '';
}

module.exports = { expandEnvRefs, pickLanIPv4 };
