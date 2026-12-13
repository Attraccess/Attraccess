import { FakeShelly, until } from '../testing/fake-shelly.test-utils';
import { ShellyNetworkError, ShellyUnauthorizedError } from './http-client';
import { ShellyRpcSocket, shellyRpcUrl } from './rpc-socket';

let fake: FakeShelly;
let open: ShellyRpcSocket[];
let onNotification: jest.Mock;
let onClose: jest.Mock;

async function connect(password?: string, timeoutMs?: number) {
  const credentials = password ? { username: 'admin', currentPassword: password } : {};
  const socket = new ShellyRpcSocket(fake.rpcUrl, credentials, { onNotification, onClose }, timeoutMs);
  open.push(socket);
  await socket.connect();
  return socket;
}

beforeEach(async () => {
  onNotification = jest.fn();
  onClose = jest.fn();
  open = [];
  fake = await FakeShelly.start();
  fake.status = { 'switch:0': { output: true } };
});
afterEach(async () => {
  for (const socket of open) socket.close();
  await fake.stop();
});

describe('Shelly RPC over WebSocket', () => {
  it('refuses an address that is no device', () => {
    expect(shellyRpcUrl('192.0.2.7')).toBe('ws://192.0.2.7/rpc');
    for (const address of ['127.0.0.1', '169.254.169.254', 'shelly.local', '192.0.2.7/x']) {
      expect(() => shellyRpcUrl(address)).toThrow();
    }
  });

  it('names itself, gets replies and passes notifications on', async () => {
    const socket = await connect();
    expect(await socket.call('Shelly.GetStatus')).toEqual({ 'switch:0': { output: true } });
    expect(fake.frames).toEqual([{ method: 'Shelly.GetStatus', src: 'attraccess', auth: undefined }]);
    fake.notify({ 'switch:0': { output: false } });
    await until(() => onNotification.mock.calls.length, 'the notification');
    expect(onNotification).toHaveBeenCalledWith('NotifyStatus', { ts: 1, 'switch:0': { output: false } });
  });

  it('answers the digest challenge, and counts up while the nonce holds', async () => {
    fake.password = 'secret';
    const socket = await connect('secret');
    await socket.call('Shelly.GetStatus');
    await socket.call('Shelly.GetStatus');
    expect(fake.frames.map(({ auth }) => auth && [auth.nonce, auth.nc, auth.username, auth.algorithm])).toEqual([
      undefined,
      [1000, 1, 'admin', 'SHA-256'],
      [1000, 2, 'admin', 'SHA-256'],
    ]);
    expect(JSON.stringify(fake.frames)).not.toContain('secret');
  });

  it('answers a new nonce when the old one is too old', async () => {
    fake.password = 'secret';
    const socket = await connect('secret');
    await socket.call('Shelly.GetStatus');
    fake.nonce = 2000;
    expect(await socket.call('Shelly.GetStatus')).toEqual(fake.status);
    expect(fake.frames.at(-1)?.auth).toMatchObject({ nonce: 2000, nc: 1 });
  });

  it('tries a wrong password once, and none when there is none', async () => {
    fake.password = 'secret';
    const wrong = await connect('wrong');
    await expect(wrong.call('Shelly.GetStatus')).rejects.toMatchObject({ credentialsSent: true });
    expect(fake.frames).toHaveLength(2);
    const none = await connect();
    const error = await none.call('Shelly.GetStatus').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ShellyUnauthorizedError);
    expect(error).toMatchObject({ credentialsSent: false });
    expect(fake.frames).toHaveLength(3);
  });

  it('gives up on a device that does not answer', async () => {
    // The limit holds for connecting as well, which takes a moment on a busy machine.
    const socket = await connect(undefined, 1000);
    fake.silent = true;
    await expect(socket.call('Shelly.GetStatus')).rejects.toMatchObject({ timedOut: true });
  });

  it('ends open requests when the connection ends, and says so once', async () => {
    const socket = await connect();
    fake.silent = true;
    const call = socket.call('Shelly.GetStatus');
    await until(() => fake.frames.length, 'the request');
    fake.disconnectAll();
    await expect(call).rejects.toBeInstanceOf(ShellyNetworkError);
    expect(onClose).toHaveBeenCalledTimes(1);
    await expect(socket.call('Shelly.GetStatus')).rejects.toBeInstanceOf(ShellyNetworkError);
  });

  it('ends only the connection when a notification cannot be handled', async () => {
    await connect();
    onNotification.mockImplementation(() => {
      throw new RangeError('too deep');
    });
    fake.notify({ 'switch:0': { output: false } });
    await until(() => onClose.mock.calls.length, 'the end of the connection');
    expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('too deep') }));
  });

  it('reports a device that cannot be reached', async () => {
    const url = fake.rpcUrl;
    await fake.stop();
    const socket = new ShellyRpcSocket(url, {}, { onNotification, onClose });
    await expect(socket.connect()).rejects.toBeInstanceOf(ShellyNetworkError);
    expect(onClose).not.toHaveBeenCalled();
    fake = await FakeShelly.start();
  });
});
