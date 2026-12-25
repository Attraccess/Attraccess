import * as fs from 'fs';
import * as https from 'https';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { downloadFile } from './update-download';

jest.mock('https', () => ({ get: jest.fn() }));

let server: net.Server | undefined;
let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-download-spec-'))));
afterEach(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  server = undefined;
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Downloads from a server that answers each request with `answer`. */
async function download(answer: (socket: net.Socket) => void, stallTimeoutMs?: number): Promise<void> {
  server = net.createServer((socket) => {
    socket.on('error', () => undefined);
    socket.once('data', () => answer(socket));
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  await downloadFile(new URL(`http://127.0.0.1:${port}/file`), path.join(dir, 'file'), 100, stallTimeoutMs);
}

const head = 'HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n';

it.each<[string, (socket: net.Socket) => void]>([
  ['never answers', () => undefined],
  ['stalls in the middle', (socket) => socket.write(`${head}12345`)],
])('gives up when the server %s', async (_name, answer) => {
  await expect(download(answer, 100)).rejects.toThrow('timed out');
});

it.each<[string, (socket: net.Socket) => void, string]>([
  ['closes in the middle', (socket) => socket.end(`${head}12345`), 'aborted'],
  ['closes without an answer', (socket) => socket.destroy(), 'socket hang up'],
  [
    'switches protocols',
    (socket) => socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n'),
    'HTTP 101',
  ],
])('fails when the server %s', async (_name, answer, message) => {
  await expect(download(answer)).rejects.toThrow(message);
});

it('fails when nothing listens at the address', async () => {
  await expect(downloadFile(new URL('http://127.0.0.1:1/file'), path.join(dir, 'file'), 100)).rejects.toThrow(
    'ECONNREFUSED',
  );
});

it('uses https for an https server', () => {
  jest.mocked(https.get).mockReturnValue({ on: jest.fn(), setTimeout: jest.fn() } as never);
  const url = new URL('https://attraccess.test/file');
  void downloadFile(url, path.join(dir, 'file'), 100);
  expect(https.get).toHaveBeenCalledWith(url, expect.any(Function));
});
