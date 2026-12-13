import { hasOpenAddress, joinAddress, originOf } from './http-address';

describe('joinAddress', () => {
  it.each([
    ['http://host', '', 'http://host'],
    ['http://host/', '', 'http://host/'],
    ['http://host/', '/on', 'http://host/on'],
    ['http://host/api/', 'on', 'http://host/api/on'],
    ['http://host/api', '?on=1', 'http://host/api?on=1'],
    ['http://host/api?key=1', '/on?x=2', 'http://host/api/on?key=1&x=2'],
    ['http://host?key=1#part', '', 'http://host?key=1'],
    // Nothing in a path leads to another host.
    ['http://host', '@evil.example/', 'http://host/@evil.example/'],
    ['http://host', '//evil.example/', 'http://host//evil.example/'],
  ])('joins %s and %s', (base, path, url) => {
    expect(joinAddress(base, path)).toBe(url);
  });
});

describe('originOf', () => {
  it.each([
    ['http://Host:80/a', 'http://host'],
    ['https://host:8443?x', 'https://host:8443'],
    ['http://{{args.host}}/a', 'http://{{args.host}}'],
    ['not an address', null],
    ['http://', null],
  ])('takes the server out of %s', (url, origin) => {
    expect(originOf(url)).toBe(origin);
  });
});

describe('hasOpenAddress', () => {
  const request = { kind: 'http' as const, method: 'GET', headers: [], body: '' };

  it.each([
    [null, 'http://{{args.host}}/a', true],
    [null, '{{args.url}}', true],
    [null, 'http://host/{{args.path}}', false],
    ['web', '/{{args.path}}', false],
  ])('connection %s, path %s: %s', (connectionId, path, open) => {
    expect(hasOpenAddress({ ...request, connectionId, path })).toBe(open);
  });
});
