import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkWebSocketInBrowser } from './checkWebSocketInBrowser';

class FakeWebSocket {
  static last: FakeWebSocket;
  onopen?: () => void;
  onerror?: () => void;
  onclose?: () => void;
  close = vi.fn();
  send = vi.fn();
  constructor(
    public url: string,
    public protocol: string,
  ) {
    FakeWebSocket.last = this;
  }
}

beforeEach(() => void vi.stubGlobal('WebSocket', FakeWebSocket));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('opens the WebSocket of the readers, sends nothing and closes it', async () => {
  const result = checkWebSocketInBrowser('https://lab.example.test:8443');
  const socket = FakeWebSocket.last;
  expect([socket.url, socket.protocol]).toEqual([
    'wss://lab.example.test:8443/api/attractap/websocket',
    'attractap-pairing.v1',
  ]);
  socket.onopen?.();
  expect(await result).toBe(true);
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(socket.send).not.toHaveBeenCalled();
});

it('fails without the subprotocol, on an error and without an answer', async () => {
  const plain = checkWebSocketInBrowser('http://lab.example.test');
  FakeWebSocket.last.protocol = '';
  FakeWebSocket.last.onopen?.();
  expect(await plain).toBe(false);

  const refused = checkWebSocketInBrowser('http://lab.example.test');
  FakeWebSocket.last.onerror?.();
  expect(await refused).toBe(false);

  vi.useFakeTimers();
  const silent = checkWebSocketInBrowser('http://lab.example.test');
  vi.advanceTimersByTime(8_000);
  expect(await silent).toBe(false);
});
