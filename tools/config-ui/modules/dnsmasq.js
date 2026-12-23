'use strict';

const fs = require('fs');

const path = require('path');

const { getEnvBoolean, normalizeDomain } = require('./env');

const DATA_DIR = process.env.DNS_DATA_DIR || '/data';

const RECORDS_FILE = path.join(DATA_DIR, 'dns-records.json');

const SETTINGS_FILE = path.join(DATA_DIR, 'dns-settings.json');

const DNSMASQ_CONF_DIR = '/etc/dnsmasq.d';

const DNSMASQ_CONF_FILE = path.join(DNSMASQ_CONF_DIR, 'records.conf');

const DNSMASQ_HOSTS_FILE = path.join(DNSMASQ_CONF_DIR, 'custom-hosts');

const LISTEN_ADDRESS = process.env.DNS_LISTEN_ADDRESS || '';

function log(message) {
  console.log(`[dnsmasq] ${message}`);
}

function loadJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

function saveJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function loadRecords() {
  return loadJson(RECORDS_FILE, []);
}

function saveRecords(records) {
  saveJson(RECORDS_FILE, records);
}

function loadSettings() {
  const envSettings = {
    upstream1: process.env.DNS_UPSTREAM_1 || '1.1.1.1',
    upstream2: process.env.DNS_UPSTREAM_2 || '8.8.8.8',
    localDomain: process.env.DNS_LOCAL_DOMAIN || '',
    logQueries: getEnvBoolean('DNS_LOG_QUERIES', false),
  };
  const stored = loadJson(SETTINGS_FILE, null);
  return stored || envSettings;
}

function saveSettings(settings) {
  saveJson(SETTINGS_FILE, settings);
}

// The base domain is the default local domain, but its addresses usually come from public DNS. Without a record here
// that answers for it, blocking the upstream lookup would only make Attraccess unreachable.
function keepsLocal(domain, records) {
  if (domain !== normalizeDomain(process.env.ATTRACCESS_BASE_DOMAIN || '')) return true;
  return (records || []).some(({ hostname }) => hostname === domain || hostname?.endsWith(`.${domain}`));
}

function generateDnsmasqConfig(settings, records) {
  const lines = ['no-resolv', 'user=root'];
  if (LISTEN_ADDRESS) {
    lines.push(`listen-address=${LISTEN_ADDRESS}`);
    lines.push('bind-interfaces');
  }
  lines.push(`server=${settings.upstream1 || '1.1.1.1'}`);
  lines.push(`server=${settings.upstream2 || '8.8.8.8'}`);
  lines.push(`addn-hosts=${DNSMASQ_HOSTS_FILE}`);

  if (settings.localDomain) {
    if (keepsLocal(settings.localDomain, records)) lines.push(`local=/${settings.localDomain}/`);
    lines.push(`domain=${settings.localDomain}`);
  }

  if (settings.logQueries) {
    lines.push('log-queries');
  }

  (records || [])
    .filter((r) => r.hostname && r.ip && r.hostname.startsWith('*.'))
    .forEach((r) => {
      const domain = r.hostname.slice(2);
      lines.push(`address=/${domain}/${r.ip}`);
    });

  return lines.join('\n') + '\n';
}

function generateHostsFile(records) {
  return (
    records
      .filter((r) => r.hostname && r.ip)
      .map((r) => `${r.ip} ${r.hostname}`)
      .join('\n') + '\n'
  );
}

function writeDnsmasqConfig(records, settings) {
  try {
    fs.mkdirSync(DNSMASQ_CONF_DIR, { recursive: true });
    fs.writeFileSync(DNSMASQ_CONF_FILE, generateDnsmasqConfig(settings, records), 'utf-8');
    fs.writeFileSync(DNSMASQ_HOSTS_FILE, generateHostsFile(records), 'utf-8');
    return true;
  } catch (err) {
    log(`failed to write config: ${err.message}`);
    return false;
  }
}

const { spawn } = require('child_process');

let dnsmasqProcess = null;

let restartTimer = null;

let stopped = false;

const RESTART_DELAY_MS = Number(process.env.DNS_RESTART_DELAY_MS) || 5000;

// ponytail: fixed 5s retry, no backoff. The boot failure is transient — at reboot
// the LAN interface (listen-address + bind-interfaces) or port 53 isn't free yet,
// which clears within seconds. Add backoff if a permanent misconfig spams the log.
function scheduleRestart() {
  if (stopped || restartTimer) return;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    log('retrying start');
    startDnsmasq();
  }, RESTART_DELAY_MS);
  if (restartTimer.unref) restartTimer.unref();
}

function startDnsmasq() {
  if (dnsmasqProcess) return;
  stopped = false;
  try {
    // ,*.conf restricts conf-dir to *.conf files so the addn-hosts file
    // (/etc/dnsmasq.d/custom-hosts) is NOT parsed as a config file. Without it
    // dnsmasq dies with "bad option at line 1 of .../custom-hosts".
    const proc = spawn('dnsmasq', ['--no-daemon', '--conf-dir=/etc/dnsmasq.d/,*.conf'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    dnsmasqProcess = proc;
    // spawn reports a failed exec (ENOENT, EAGAIN under memory pressure at boot)
    // as an async error event, not a throw — and an unhandled one kills config-ui.
    // Attach before touching proc.stdout: on EMFILE/ENFILE the stdio streams are
    // never created, so wiring them throws and would leave 'error' unhandled.
    // Events from a superseded proc are ignored so a process killed by a restart
    // can't clear the live reference and respawn a second dnsmasq.
    proc.on('error', (err) => {
      log(`failed to start: ${err.message}`);
      if (dnsmasqProcess !== proc) return;
      dnsmasqProcess = null;
      scheduleRestart();
    });
    proc.on('exit', (code) => {
      log(`exited with code ${code}`);
      if (dnsmasqProcess !== proc) return;
      dnsmasqProcess = null;
      scheduleRestart();
    });
    proc.stdout.on('data', (data) => log(`${data.toString().trim()}`));
    proc.stderr.on('data', (data) => log(`${data.toString().trim()}`));
    log(`started (pid ${proc.pid})`);
  } catch (err) {
    // Malformed args/options, or EMFILE/ENFILE leaving proc.stdout undefined.
    log(`failed to start: ${err.message}`);
    dnsmasqProcess = null;
    scheduleRestart();
  }
}

function stopDnsmasq() {
  stopped = true;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (dnsmasqProcess) {
    dnsmasqProcess.kill('SIGTERM');
    dnsmasqProcess = null;
  }
}

function reloadDnsmasq() {
  if (dnsmasqProcess && dnsmasqProcess.pid) {
    try {
      process.kill(dnsmasqProcess.pid, 'SIGHUP');
      log('sent SIGHUP');
    } catch (err) {
      log(`failed to send SIGHUP: ${err.message}`);
    }
  }
}

function writeHostsAndReload(records) {
  try {
    fs.writeFileSync(DNSMASQ_HOSTS_FILE, generateHostsFile(records), 'utf-8');
  } catch (err) {
    log(`failed to write hosts file: ${err.message}`);
  }
  reloadDnsmasq();
}

function restartDnsmasq(records, settings) {
  stopDnsmasq();
  writeDnsmasqConfig(records, settings);
  startDnsmasq();
}

function applyAndReload(records) {
  saveRecords(records);
  writeHostsAndReload(records);
}

function getDnsmasqStatus() {
  if (!dnsmasqProcess) return { running: false, pid: null };
  try {
    process.kill(dnsmasqProcess.pid, 0);
    return { running: true, pid: dnsmasqProcess.pid };
  } catch {
    return { running: false, pid: null };
  }
}

const crypto = require('crypto');

const HOSTNAME_PATTERN =
  /^(\*\.)?(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|[01]?\d?\d)(\.(25[0-5]|2[0-4]\d|[01]?\d?\d)){3}$/;

const IPV6_PATTERN = /^[0-9a-fA-F:]+$/;

function isValidHostname(value) {
  return typeof value === 'string' && HOSTNAME_PATTERN.test(value);
}

function isValidIp(value) {
  if (typeof value !== 'string') return false;
  if (IPV4_PATTERN.test(value)) return true;
  return IPV6_PATTERN.test(value) && value.includes(':');
}

// ponytail: fixed 5s retry, no backoff. The boot failure is transient — at reboot
// the LAN interface (listen-address + bind-interfaces) or port 53 isn't free yet,
// which clears within seconds. Add backoff if a permanent misconfig spams the log.

async function createRecord(req, res, helpers) {
  const body = await helpers.readBody(req);
  if (!body.hostname || !body.ip) {
    helpers.sendJson(res, 400, { error: 'hostname and ip required' });
    return true;
  }
  if (!isValidHostname(body.hostname) || !isValidIp(body.ip)) {
    helpers.sendJson(res, 400, { error: 'invalid hostname or ip' });
    return true;
  }
  const records = loadRecords();
  const newRecord = { id: crypto.randomUUID(), hostname: body.hostname, ip: body.ip };
  records.push(newRecord);
  applyAndReload(records);
  helpers.sendJson(res, 201, newRecord);
  return true;
}

async function updateRecord(subParts, req, res, helpers) {
  const id = subParts[1];
  const body = await helpers.readBody(req);
  const records = loadRecords();
  const idx = records.findIndex((r) => r.id === id);
  if (idx === -1) {
    helpers.sendJson(res, 404, { error: 'record not found' });
    return true;
  }
  if (body.hostname !== undefined && !isValidHostname(body.hostname)) {
    helpers.sendJson(res, 400, { error: 'invalid hostname' });
    return true;
  }
  if (body.ip !== undefined && !isValidIp(body.ip)) {
    helpers.sendJson(res, 400, { error: 'invalid ip' });
    return true;
  }
  if (body.hostname) records[idx].hostname = body.hostname;
  if (body.ip) records[idx].ip = body.ip;
  applyAndReload(records);
  helpers.sendJson(res, 200, records[idx]);
  return true;
}

async function deleteRecord(subParts, res, helpers) {
  const id = subParts[1];
  let records = loadRecords();
  const before = records.length;
  records = records.filter((r) => r.id !== id);
  if (records.length === before) {
    helpers.sendJson(res, 404, { error: 'record not found' });
    return true;
  }
  applyAndReload(records);
  helpers.sendJson(res, 200, { deleted: true });
  return true;
}

async function updateSettings(req, res, helpers) {
  const body = await helpers.readBody(req);
  const settings = loadSettings();
  if (body.upstream1 !== undefined) settings.upstream1 = body.upstream1;
  if (body.upstream2 !== undefined) settings.upstream2 = body.upstream2;
  if (body.localDomain !== undefined) settings.localDomain = body.localDomain;
  if (body.logQueries !== undefined) settings.logQueries = Boolean(body.logQueries);
  saveSettings(settings);
  restartDnsmasq(loadRecords(), settings);
  helpers.sendJson(res, 200, settings);
  return true;
}

const dnsmasqModule = {
  id: 'dnsmasq',
  label: 'DNS Server',

  init() {
    const enabled = getEnvBoolean('DNS_SERVER_ENABLED', false);
    if (!enabled) {
      log('disabled (set DNS_SERVER_ENABLED=true to enable)');
      return;
    }
    const records = loadRecords();
    const settings = loadSettings();
    writeDnsmasqConfig(records, settings);
    startDnsmasq();
  },

  shutdown() {
    stopDnsmasq();
  },

  async handleRequest(method, subPath, subParts, req, res, helpers) {
    if (method === 'GET' && subPath === '/status') {
      helpers.sendJson(res, 200, getDnsmasqStatus());
      return true;
    }

    if (method === 'GET' && subPath === '/records') {
      helpers.sendJson(res, 200, loadRecords());
      return true;
    }

    if (method === 'POST' && subPath === '/records') {
      return createRecord(req, res, helpers);
    }

    if (method === 'PUT' && subParts[0] === 'records' && subParts[1]) {
      return updateRecord(subParts, req, res, helpers);
    }

    if (method === 'DELETE' && subParts[0] === 'records' && subParts[1]) {
      return deleteRecord(subParts, res, helpers);
    }

    if (method === 'GET' && subPath === '/settings') {
      helpers.sendJson(res, 200, loadSettings());
      return true;
    }

    if (method === 'PUT' && subPath === '/settings') {
      return updateSettings(req, res, helpers);
    }

    return false;
  },
};

module.exports = dnsmasqModule;
