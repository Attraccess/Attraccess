import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { app } from 'electron';
import { osAdapter } from './platform-adapter';
import { state } from './state';
import { setTrayState } from './tray';
import { signPayload, throwawayKey } from './update-test-keys';
import * as updateDownload from './update-download';
import { handleUpdateOffer } from './updater';

jest.mock('electron', () => ({ app: { getVersion: jest.fn(), getPath: jest.fn(), getLocale: () => 'en-US' } }));
jest.mock('./platform-adapter', () => ({ osAdapter: { updateExtension: '.bin', applyUpdate: jest.fn() } }));
jest.mock('./tray', () => ({ setTrayState: jest.fn() }));
jest.mock('./release-keys', () => ({ RELEASE_PUBLIC_KEYS: { active: null, spare: null } }));
const { RELEASE_PUBLIC_KEYS: trusted } = jest.requireMock<{
  RELEASE_PUBLIC_KEYS: { active: string | null; spare: string | null };
}>('./release-keys');

const active = throwawayKey();
const spare = throwawayKey();
const content = Buffer.from('a new companion');
const file = {
  platform: process.platform,
  arch: process.arch,
  filename: 'not-used-as-a-path',
  size: content.length,
  sha256: createHash('sha256').update(content).digest('hex'),
};
const release = { format: 'attraccess-companion-release', v: 1, version: '1.2.0', buildId: 'abc', files: [file] };

let server: http.Server;
let serverUrl: string;
let requests: string[];
let respond: (res: http.ServerResponse) => void;
let temp: string;
let installed: Buffer[];

const signed = (changes: object = {}, key = active.privateKey) => signPayload({ ...release, ...changes }, key);
const offer = (changes: object = {}) => ({
  version: '1.2.0',
  downloadUrl: '/download',
  signedRelease: signed(),
  ...changes,
});
const run = (changes: object = {}) => handleUpdateOffer(serverUrl, offer(changes));
const waitsForUnlock = () =>
  until(() => jest.mocked(console.info).mock.calls.some(([line]) => String(line).includes('unlocked')));
const until = async (condition: () => boolean) => {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 10));
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    requests.push(req.url ?? '');
    respond(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'updater-spec-'));
  requests = [];
  installed = [];
  respond = (res) => res.end(content);
  Object.assign(trusted, { active: active.publicKey, spare: spare.publicKey });
  Object.assign(state, { updateInProgress: false, updateRefused: false, kioskLocked: false, allowQuit: false });
  state.tray = { setToolTip: jest.fn() } as unknown as typeof state.tray;
  jest.mocked(app.getVersion).mockReturnValue('1.1.9');
  jest.mocked(app.getPath).mockReturnValue(temp);
  jest.mocked(osAdapter.applyUpdate).mockImplementation(async (dest, _version, allowQuit) => {
    installed.push(fs.readFileSync(dest));
    fs.unlinkSync(dest);
    allowQuit();
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(temp, { recursive: true, force: true });
});

function expectRefused() {
  expect(osAdapter.applyUpdate).not.toHaveBeenCalled();
  expect(state.updateRefused).toBe(true);
  expect(setTrayState).toHaveBeenCalled();
  expect(state.updateInProgress).toBe(false);
  expect(fs.readdirSync(temp)).toEqual([]);
}

it.each([
  ['active', active],
  ['spare', spare],
])('installs a newer release signed with the %s key and cleans up', async (_name, key) => {
  await run({ signedRelease: signed({}, key.privateKey) });
  expect(requests).toEqual(['/download']);
  expect(installed).toEqual([content]);
  expect(state.allowQuit).toBe(true);
  expect(state.updateRefused).toBe(false);
  expect(state.updateInProgress).toBe(false);
  expect(fs.readdirSync(temp)).toEqual([]);
});

it.each<[string, () => object]>([
  ['no signature', () => ({ signedRelease: undefined })],
  ['a changed signature', () => ({ signedRelease: signed().slice(0, -4) + 'AAAA' })],
  ['an unknown key', () => ({ signedRelease: signed({}, throwawayKey().privateKey) })],
  ['a malformed token', () => ({ signedRelease: 'nonsense' })],
  ['the installed version', () => ({ version: '1.1.9', signedRelease: signed({ version: '1.1.9' }) })],
  ['an older version', () => ({ version: '1.0.0', signedRelease: signed({ version: '1.0.0' }) })],
  ['an offered version that is not the signed one', () => ({ version: '1.3.0' })],
  ['another platform', () => ({ signedRelease: signed({ files: [{ ...file, platform: 'other' }] }) })],
  ['another architecture', () => ({ signedRelease: signed({ files: [{ ...file, arch: 'other' }] }) })],
  ['two files for this PC', () => ({ signedRelease: signed({ files: [file, file] }) })],
  ['an absolute address elsewhere', () => ({ downloadUrl: 'http://localhost:1/download' })],
  ['a protocol-relative address', () => ({ downloadUrl: '//localhost:1/download' })],
  ['user info', () => ({ downloadUrl: serverUrl.replace('//', '//user@') + '/download' })],
  ['user info before another host', () => ({ downloadUrl: `${serverUrl}@localhost:1/download` })],
  ['another protocol', () => ({ downloadUrl: 'file:///etc/hostname' })],
])('refuses %s without any request', async (_name, changes) => {
  await run(changes());
  expect(requests).toEqual([]);
  expectRefused();
});

it.each([
  ['1.9.0', '1.10.0'],
  ['1.9.9', '2.0.0'],
])('updates %s to %s', async (current, version) => {
  jest.mocked(app.getVersion).mockReturnValue(current);
  await run({ version, signedRelease: signed({ version }) });
  expect(installed).toEqual([content]);
});

it.each([
  ['1.9.0', '1.8.5'],
  ['2.0.0', '1.10.0'],
  ['1.10.0', '1.9.0'],
])('does not take %s back to %s', async (current, version) => {
  jest.mocked(app.getVersion).mockReturnValue(current);
  await run({ version, signedRelease: signed({ version }) });
  expect(requests).toEqual([]);
  expectRefused();
});

it.each([[undefined], [null], ['text']])('refuses an offer without data: %s', async (data) => {
  await handleUpdateOffer(serverUrl, data as never);
  expect(requests).toEqual([]);
  expectRefused();
});

it('refuses everything while no public key is set', async () => {
  Object.assign(trusted, { active: null, spare: null });
  await run();
  expect(requests).toEqual([]);
  expectRefused();
});

it('does not follow a redirect', async () => {
  respond = (res) => res.writeHead(302, { location: '/elsewhere' }).end();
  await run();
  expect(requests).toEqual(['/download']);
  expectRefused();
});

it('stops a download at the signed size', async () => {
  let closed = false;
  // Never ends: only the size limit can finish this download.
  respond = (res) => {
    res.on('close', () => (closed = true));
    res.write(Buffer.alloc(content.length + 1));
  };
  await run();
  await until(() => closed);
  expectRefused();
});

it.each([
  ['short', content.subarray(1)],
  ['different', Buffer.from(content).fill('x')],
])('refuses and removes a %s file', async (_name, body) => {
  respond = (res) => res.end(body);
  await run();
  expectRefused();
});

it('reports a failed download without the note, and takes the next offer', async () => {
  respond = (res) => res.writeHead(500).end();
  await run();
  expect(state.updateRefused).toBe(false);
  expect(state.tray?.setToolTip).toHaveBeenLastCalledWith(expect.stringContaining('could not be installed'));
  expect(fs.readdirSync(temp)).toEqual([]);
  respond = (res) => res.end(content);
  await run();
  expect(installed).toEqual([content]);
});

it('keeps the note until a later valid update proceeds', async () => {
  await run({ signedRelease: undefined });
  expect(state.updateRefused).toBe(true);
  await run();
  expect(state.updateRefused).toBe(false);
  expect(installed).toEqual([content]);
});

it('keeps the note when a retried download fails before it could be checked', async () => {
  respond = (res) => res.end('something else');
  await run();
  expect(state.updateRefused).toBe(true);
  respond = (res) => res.writeHead(500).end();
  await run();
  expect(state.updateRefused).toBe(true);
  expect(state.tray?.setToolTip).toHaveBeenLastCalledWith(
    expect.stringMatching(/^Update not installed: .*\n.*could not be installed$/),
  );
});

it('keeps the note and the reason when the download cannot be removed', async () => {
  jest.spyOn(fs.promises, 'rm').mockRejectedValue(new Error('EBUSY'));
  respond = (res) => res.end('something else');
  await run();
  expect(state.updateRefused).toBe(true);
  expect(state.updateInProgress).toBe(false);
  expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/refused: download has \d+ bytes/));
});

it('tries the latest offer that arrived meanwhile when the running update fails', async () => {
  let fail: () => void = () => undefined;
  respond = (res) => (fail = () => res.destroy());
  const running = run();
  await until(() => requests.length === 1);
  await run({ downloadUrl: '/second' });
  await run({ downloadUrl: '/third' });
  expect(requests).toEqual(['/download']);
  respond = (res) => res.end(content);
  fail();
  await running;
  expect(requests).toEqual(['/download', '/third']);
  expect(installed).toEqual([content]);
  expect(state.updateInProgress).toBe(false);
});

it('waits for the unlock, ignores repeated offers meanwhile, and installs once', async () => {
  // The lock arrives while the download runs.
  respond = (res) => {
    state.kioskLocked = true;
    res.end(content);
  };
  const waiting = run();
  await waitsForUnlock();
  await run();
  await run({ signedRelease: undefined });
  expect(requests).toEqual(['/download']);
  expect(osAdapter.applyUpdate).not.toHaveBeenCalled();
  expect(state.allowQuit).toBe(false);
  expect(state.updateRefused).toBe(false);
  expect(state.updateInProgress).toBe(true);
  state.kioskLocked = false;
  await waiting;
  expect(installed).toEqual([content]);
  expect(state.updateInProgress).toBe(false);
});

it('waits again when the PC is locked during the last check', async () => {
  state.kioskLocked = true;
  const verify = jest.spyOn(updateDownload, 'verifyDownload');
  const waiting = run();
  await waitsForUnlock();
  jest.mocked(console.info).mockClear();
  verify.mockImplementationOnce(async () => void (state.kioskLocked = true));
  state.kioskLocked = false;
  await waitsForUnlock();
  expect(osAdapter.applyUpdate).not.toHaveBeenCalled();
  expect(state.allowQuit).toBe(false);
  state.kioskLocked = false;
  await waiting;
  expect(installed).toEqual([content]);
});

it('checks the file again after the unlock', async () => {
  state.kioskLocked = true;
  const waiting = run();
  await waitsForUnlock();
  const [dir] = fs.readdirSync(temp);
  fs.writeFileSync(path.join(temp, dir, 'companion-update-1.2.0.bin'), 'replaced meanwhile');
  state.kioskLocked = false;
  await waiting;
  expectRefused();
});

it('keeps a download the adapter left in place, and removes it when the install fails', async () => {
  jest.mocked(osAdapter.applyUpdate).mockResolvedValueOnce(undefined);
  await run();
  expect(fs.readdirSync(temp)).toHaveLength(1);
  fs.rmSync(path.join(temp, fs.readdirSync(temp)[0]), { recursive: true });
  jest.mocked(osAdapter.applyUpdate).mockRejectedValueOnce(new Error('spawn failed'));
  await run();
  expect(fs.readdirSync(temp)).toEqual([]);
  expect(state.updateInProgress).toBe(false);
  expect(state.tray?.setToolTip).toHaveBeenLastCalledWith(expect.stringContaining('could not be installed'));
});
