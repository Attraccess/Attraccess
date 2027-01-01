import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const ports: number[] = [];
jest.mock('node:http', () => {
  const actual = jest.requireActual<typeof import('node:http')>('node:http');
  return { ...actual, request: (options: object, done: never) => actual.request({ ...options, port: ports[0] }, done) };
});
jest.mock('node:https', () => {
  const actual = jest.requireActual<typeof import('node:http')>('node:http');
  // Nothing listens on the secure port of the fixture.
  return { request: (options: object, done: never) => actual.request({ ...options, port: 1 }, done) };
});

import { isWagoController } from './recognise';

describe('recognising a WAGO controller by its web page', () => {
  let server: Server;
  const serve = async (listener: RequestListener) => {
    server = createServer(listener);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    ports[0] = (server.address() as AddressInfo).port;
  };
  afterEach(() => {
    server.closeAllConnections();
    server.close();
  });

  it.each<[string, RequestListener, boolean]>([
    [
      'redirects to its web-based management',
      (_, response) => response.writeHead(302, { location: '/wbm/' }).end(),
      true,
    ],
    ['names WAGO in the page', (_, response) => response.end('<title>WAGO Web-based Management</title>'), true],
    ['is another device', (_, response) => response.end('<title>Router</title>'), false],
    ['sends a long page without the name', (_, response) => response.end('x'.repeat(100_000)), false],
    ['never answers', () => undefined, false],
  ])('%s', async (_case, listener, expected) => {
    await serve(listener);
    await expect(isWagoController('127.0.0.1', 300)).resolves.toBe(expected);
  });

  it('only asks for the start page and sends no login', async () => {
    const seen: unknown[] = [];
    await serve((request, response) => {
      seen.push([request.method, request.url, request.headers.authorization]);
      response.end('WAGO');
    });
    await isWagoController('127.0.0.1', 300);
    expect(seen).toEqual([['GET', '/', undefined]]);
  });
});
