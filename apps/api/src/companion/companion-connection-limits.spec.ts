import type { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';
import type { IncomingMessage } from 'http';
import { HandshakeRefusedError } from '../attractap/security/handshake-limiter';
import {
  COMPANION_MAX_UNAUTHENTICATED_PER_ADDRESS,
  COMPANION_MAX_UNAUTHENTICATED_TOTAL,
  CompanionConnection,
  CompanionConnectionLimits,
} from './companion-connection-limits';

const MINUTE = 60_000;

function request(address: string, headers: Record<string, string> = {}): IncomingMessage {
  return { headers, socket: { remoteAddress: address } } as unknown as IncomingMessage;
}

function limitsFor(trustProxy?: string): CompanionConnectionLimits {
  return new CompanionConnectionLimits({ get: () => ({ TRUST_PROXY: trustProxy }) } as unknown as ConfigService);
}

class FakeSocket extends EventEmitter {
  close = jest.fn();
}

describe('CompanionConnectionLimits', () => {
  let limits: CompanionConnectionLimits;

  beforeEach(() => {
    jest.useFakeTimers();
    limits = limitsFor();
  });

  afterEach(() => jest.useRealTimers());

  function open(address = '10.0.0.1', headers = {}): { socket: FakeSocket; connection: CompanionConnection } {
    const socket = new FakeSocket();
    return { socket, connection: limits.open(socket as never, request(address, headers)) };
  }

  describe('before the upgrade', () => {
    it.each(['https://example.com', 'null', ''])('refuses the Origin header "%s"', (origin) => {
      expect(limits.refusal(request('10.0.0.1', { origin }))).toBe(403);
    });

    it('refuses more unauthenticated sockets of one address, but not of another one', () => {
      for (let i = 0; i < COMPANION_MAX_UNAUTHENTICATED_PER_ADDRESS; i++) {
        expect(limits.refusal(request('10.0.0.1'))).toBeNull();
        open();
      }
      expect(limits.refusal(request('10.0.0.1'))).toBe(503);
      expect(limits.refusal(request('10.0.0.2'))).toBeNull();
    });

    it('refuses more unauthenticated sockets in total', () => {
      const opened = Array.from({ length: COMPANION_MAX_UNAUTHENTICATED_TOTAL }, (_, i) => open(`10.0.${i % 100}.1`));
      expect(limits.refusal(request('10.9.9.9'))).toBe(503);
      opened[0].connection.closed();
      expect(limits.refusal(request('10.9.9.9'))).toBeNull();
    });

    it('frees a slot once, by signing in or closing', () => {
      const [first, second] = [open(), open()];
      first.connection.signedIn();
      first.connection.closed();
      expect(limits.unauthenticatedCount).toBe(1);
      second.connection.closed();
      second.connection.closed();
      expect(limits.unauthenticatedCount).toBe(0);
      expect(limits.trackedAddresses).toBe(0);
    });

    it.each([
      ['1', '1.1.1.1', '2.2.2.2', null],
      // Without a trusted proxy, everybody behind it shares its address.
      [undefined, '1.1.1.1', '2.2.2.2', 503],
      ['1', '2001:db8:1:1::1', '2001:db8:1:1::2', 503],
      ['1', '2001:db8:1:1::1', '2001:db8:1:2::1', null],
    ])('with TRUST_PROXY %s, a full %s refuses %s: %s', (trustProxy, full, other, expected) => {
      limits = limitsFor(trustProxy);
      for (let i = 0; i < COMPANION_MAX_UNAUTHENTICATED_PER_ADDRESS; i++) open('10.0.0.1', { 'x-forwarded-for': full });
      expect(limits.refusal(request('10.0.0.1', { 'x-forwarded-for': other }))).toBe(expected);
    });
  });

  describe('time to sign in', () => {
    it('closes an idle socket after 30 s', () => {
      const { socket } = open();
      jest.advanceTimersByTime(29_999);
      expect(socket.close).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(socket.close).toHaveBeenCalledWith(1008, expect.any(String));
    });

    it('does not count the time the server works on a sign-in', async () => {
      const { socket, connection } = open();
      jest.advanceTimersByTime(20_000);
      let finish = () => undefined as void;
      const attempt = connection.attempt(() => new Promise<void>((resolve) => (finish = resolve)));
      jest.advanceTimersByTime(MINUTE);
      finish();
      await attempt;
      jest.advanceTimersByTime(9_999);
      expect(socket.close).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(socket.close).toHaveBeenCalledTimes(1);
    });

    it.each(['signedIn', 'closed'] as const)('leaves no timer after %s, also during an attempt', async (end) => {
      const { socket, connection } = open();
      await connection.attempt(async () => connection[end]());
      expect(jest.getTimerCount()).toBe(0);
      jest.advanceTimersByTime(MINUTE);
      expect(socket.close).not.toHaveBeenCalled();
    });
  });

  describe('messages', () => {
    it('closes at message 121 within 10 s, also when signed in', () => {
      const { socket, connection } = open();
      connection.signedIn();
      for (let i = 0; i < 120; i++) socket.emit('message');
      expect(socket.close).not.toHaveBeenCalled();
      socket.emit('message');
      socket.emit('message');
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(socket.close).toHaveBeenCalledWith(1008, expect.any(String));
    });

    it('starts again after 10 s', () => {
      const { socket, connection } = open();
      connection.signedIn();
      for (let window = 0; window < 3; window++) {
        for (let i = 0; i < 120; i++) socket.emit('message');
        jest.advanceTimersByTime(10_000);
      }
      expect(socket.close).not.toHaveBeenCalled();
    });
  });

  describe('attempts', () => {
    it('ignores a second attempt while one is running, and allows one afterwards', async () => {
      const { connection } = open();
      let finish = () => undefined as void;
      const first = connection.attempt(() => new Promise<void>((resolve) => (finish = resolve)));
      const second = jest.fn();
      await connection.attempt(second);
      expect(second).not.toHaveBeenCalled();
      finish();
      await first;
      await connection.attempt(second);
      expect(second).toHaveBeenCalledTimes(1);
    });

    it('aborts the running attempt when the socket closes', async () => {
      const { connection } = open();
      const attempt = connection.attempt(
        (signal) =>
          new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
          ),
      );
      connection.closed();
      await expect(attempt).resolves.toBeUndefined();
    });

    it('closes with 1013 when too many wait, and passes on other errors', async () => {
      const { socket, connection } = open();
      await expect(connection.attempt(() => Promise.reject(new Error('database down')))).rejects.toThrow('database');
      expect(socket.close).not.toHaveBeenCalled();
      await connection.attempt(() => Promise.reject(new HandshakeRefusedError('full')));
      expect(socket.close).toHaveBeenCalledWith(1013, expect.any(String));
    });
  });

  describe('registrations', () => {
    const register = (address?: string) => open(address).connection.reserveRegistration();

    it('allows one per connection', () => {
      const { connection } = open();
      expect(connection.reserveRegistration()).not.toBeNull();
      expect(connection.reserveRegistration()).toBeNull();
    });

    it('allows 20 per address in 10 minutes', () => {
      for (let i = 0; i < 20; i++) expect(register()).not.toBeNull();
      expect(register()).toBeNull();
      expect(register('10.0.0.2')).not.toBeNull();
      jest.advanceTimersByTime(10 * MINUTE);
      expect(register()).not.toBeNull();
    });

    it('allows 60 per hour in total, and a refused one uses no budget', () => {
      for (let i = 0; i < 60; i++) expect(register(`10.0.0.${i}`)).not.toBeNull();
      for (let i = 0; i < 30; i++) expect(register('10.1.0.1')).toBeNull();
      jest.advanceTimersByTime(60 * MINUTE);
      expect(register('10.1.0.1')).not.toBeNull();
    });

    it('gives both budgets back when the registration fails', () => {
      for (let i = 0; i < 100; i++) register()?.();
      for (let i = 0; i < 20; i++) expect(register()).not.toBeNull();
      for (let i = 0; i < 40; i++) expect(register(`10.1.0.${i}`)).not.toBeNull();
      expect(register('10.2.0.1')).toBeNull();
    });
  });
});
