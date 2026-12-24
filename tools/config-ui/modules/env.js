'use strict';

// Example values from .env.docker-compose. They mean "not configured".
const PLACEHOLDERS = new Set(['your-token', 'your-zone-id', 'your-domain.record']);

function getEnvBoolean(name, defaultValue = false) {
  const raw = process.env[name];
  if (raw == null) return defaultValue;
  const normalized = String(raw).trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function getEnvNumber(name, defaultValue) {
  const raw = process.env[name];
  if (raw == null || raw === '') return defaultValue;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : defaultValue;
}

function getEnvSetting(name) {
  const value = (process.env[name] || '').trim();
  return PLACEHOLDERS.has(value) ? '' : value;
}

function normalizeDomain(value) {
  return value.trim().toLowerCase().replace(/\.$/, '');
}

module.exports = { getEnvBoolean, getEnvNumber, getEnvSetting, normalizeDomain };
