import { describe, it, expect } from 'vitest';
import { createServer } from 'node:net';
import { findFreePort, isListening, isPortFree } from './find-free-port.mts';

describe('isPortFree', () => {
  it('returns true for a port nothing is bound to', async () => {
    const free = await isPortFree(0);
    expect(free).toBe(true);
  });

  it('returns false for a port that is currently bound', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      expect(await isPortFree(port)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('isPortFree on loopback', () => {
  it.each(['::1', '127.0.0.1'])('returns false while another server listens only on %s', async (host) => {
    const server = createServer();
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, host, resolve);
      });
    } catch {
      return; // This machine has no such loopback address.
    }
    const port = (server.address() as { port: number }).port;
    try {
      expect(await isListening(port, host)).toBe(true);
      expect(await isPortFree(port)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    expect(await isListening(port, host)).toBe(false);
  });
});

describe('findFreePort', () => {
  it('returns the starting port when it is free', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
    const port = (server.address() as { port: number }).port;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await findFreePort(port, 10)).toBe(port);
  });

  it('skips occupied ports and returns the next free one', async () => {
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '0.0.0.0', resolve));
    const blocked = (blocker.address() as { port: number }).port;
    try {
      const result = await findFreePort(blocked, 10);
      expect(result).toBeGreaterThan(blocked);
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  it('throws when no port is free within maxAttempts', async () => {
    const blockers: ReturnType<typeof createServer>[] = [];
    try {
      const blocker = createServer();
      await new Promise<void>((resolve) => blocker.listen(0, '0.0.0.0', resolve));
      const start = (blocker.address() as { port: number }).port;
      blockers.push(blocker);
      await expect(findFreePort(start, 1)).rejects.toThrow(/No free port/);
    } finally {
      for (const b of blockers) {
        await new Promise<void>((resolve) => b.close(() => resolve()));
      }
    }
  });
});
