import { describe, expect, it } from 'vitest';
import { exactOrigin } from './exactOrigin';
import { isValidTrustProxy } from './isValidTrustProxy';
import { mcpClientsProblem } from './mcpClientsProblem';

describe('exactOrigin', () => {
  it.each([
    ['https://app.example.com', 'https://app.example.com'],
    ['HTTPS://App.example.com:443/', 'https://app.example.com'],
    ['http://localhost:4200', 'http://localhost:4200'],
    ['https://*.example.com', null],
    ['https://app.example.com/path', null],
    ['https://user@app.example.com', null],
    ['ftp://app.example.com', null],
    ['app.example.com', null],
  ])('%s → %s', (entry, origin) => {
    expect(exactOrigin(entry)).toBe(origin);
  });
});

describe('isValidTrustProxy', () => {
  it.each(['', ' ', '1', 'true', 'OFF', 'loopback, 10.0.0.0/8', '::1', 'fd00::/8,uniquelocal'])(
    'accepts "%s"',
    (value) => expect(isValidTrustProxy(value)).toBe(true),
  );
  it.each(['yes', '10.0.0.0/33', 'loopback,', 'proxy.example.com', '-1'])('refuses "%s"', (value) =>
    expect(isValidTrustProxy(value)).toBe(false),
  );
});

describe('mcpClientsProblem', () => {
  const client = (over = {}) => ({ client_id: 'desktop', redirect_uris: ['https://a.example/cb'], ...over });
  it.each([
    ['', null],
    [JSON.stringify([client(), client({ client_id: 'b', redirect_uris: ['http://localhost:8080/cb'] })]), null],
    ['[', 'json'],
    ['{}', 'list'],
    ['[null]', 'clientId'],
    [JSON.stringify([client({ client_id: 'with space' })]), 'clientId'],
    [JSON.stringify([client(), client()]), 'clientId'],
    [JSON.stringify([client({ redirect_uris: [] })]), 'redirectUris'],
    [JSON.stringify([client({ redirect_uris: ['http://a.example/cb'] })]), 'redirectUris'],
    [JSON.stringify([client({ redirect_uris: ['https://a.example/#x'] })]), 'redirectUris'],
    [JSON.stringify([client({ redirect_uris: ['https://u:p@a.example/'] })]), 'redirectUris'],
    [JSON.stringify([client({ redirect_uris: ['nope'] })]), 'redirectUris'],
  ])('%s → %s', (raw, problem) => {
    expect(mcpClientsProblem(raw)).toBe(problem);
  });
});
