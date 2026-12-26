import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PrinterError } from '../contract';
import { baseUrl, commandFailure, encodePath, printerFetch } from './http';

describe('requests to a printer', () => {
  let server: Server | null = null;

  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = null;
  });

  it('tells a request that never left from one the printer may have acted on', async () => {
    server = createServer((request) => request.socket.destroy());
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    await expect(printerFetch(new URL('/', baseUrl('127.0.0.1', port)), { timeoutMs: 2000 })).rejects.toMatchObject({
      code: 'timeout',
    });
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await expect(printerFetch(new URL('/', baseUrl('127.0.0.1', port)), { timeoutMs: 2000 })).rejects.toMatchObject({
      code: 'unreachable',
    });
  });

  it('names the outcome of a command by its error', () => {
    const outcome = (error: unknown) => commandFailure(error);
    expect(outcome(new PrinterError('timeout'))).toEqual({ outcome: 'unconfirmed', reason: 'timeout' });
    expect(outcome(new PrinterError('unreachable'))).toEqual({ outcome: 'unreachable', reason: 'unreachable' });
    expect(outcome(new PrinterError('invalid', 'a path'))).toEqual({ outcome: 'refused', reason: 'invalid' });
    expect(outcome(new PrinterError('auth_failed'))).toEqual({ outcome: 'rejected', reason: 'auth_failed' });
    expect(outcome(new PrinterError('rejected', 'status_409'))).toEqual({ outcome: 'rejected', reason: 'status_409' });
    expect(outcome(new Error('secret path'))).toEqual({ outcome: 'unconfirmed', reason: 'timeout' });
  });

  it('encodes each part of a path', () => {
    expect(encodePath('a b/#1?.gcode')).toBe('a%20b/%231%3F.gcode');
  });
});
