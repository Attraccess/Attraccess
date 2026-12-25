import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// The macOS hook also signs; there is no rcodesign here.
jest.mock('child_process', () => ({ execFileSync: jest.fn(), spawnSync: jest.fn(() => ({})) }));

const config = require('../electron-builder.config.cjs');
// electron-builder's Arch enum, which jest cannot load.
const Arch = { x64: 1, arm64: 3 };
const root = path.join(__dirname, '../../..');

/** The five packages that are shipped, with the npm package holding the native part of `usb` for each. */
const TARGETS = [
  ['linux', 'x64', 'usb-linux-x64-gnu'],
  ['linux', 'arm64', 'usb-linux-arm64-gnu'],
  ['darwin', 'x64', 'usb-darwin-x64'],
  ['darwin', 'arm64', 'usb-darwin-arm64'],
  ['win32', 'x64', 'usb-win32-x64-msvc'],
] as const;

let appOutDir: string;
let resources: string;
beforeEach(() => {
  jest.clearAllMocks();
  appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-pack-'));
  resources = path.join(appOutDir, 'resources');
});
afterEach(() => fs.rmSync(appOutDir, { recursive: true, force: true }));

function pack(platform: string, arch: 'x64' | 'arm64') {
  return require(config.afterPack)({
    electronPlatformName: platform,
    arch: Arch[arch],
    appOutDir,
    packager: { appInfo: { productFilename: 'Companion' }, getResourcesDir: () => resources },
  });
}

/** Every file below the app's node_modules. */
function modules(): string[] {
  const base = path.join(resources, 'node_modules');
  return (fs.readdirSync(base, { recursive: true }) as string[])
    .filter((entry) => fs.statSync(path.join(base, entry)).isFile())
    .map((entry) => entry.split(path.sep).join('/'))
    .sort();
}

it.each(TARGETS)('puts usb and only its own binary into the %s %s package', async (platform, arch, native) => {
  await pack(platform, arch);
  expect(modules()).toEqual(
    [
      `@node-usb/${native}/package.json`,
      `@node-usb/${native}/${native.replace('usb-', 'usb.')}.node`,
      'usb/dist/index.js',
      'usb/index.js',
      'usb/package.json',
    ].sort(),
  );
});

// The JavaScript is the same in all five. The package lies outside the workspace, so only what was packed is found.
const host = TARGETS.find(([platform, arch]) => platform === process.platform && arch === process.arch);
(host ? it : it.skip)('packs a usb module that loads', async () => {
  await pack(process.platform, process.arch as 'x64' | 'arm64');
  const load = `new (require(${JSON.stringify(path.join(resources, 'node_modules/usb'))}).WebUSB)({ allowAllDevices: true })`;
  const { status, stderr } = jest
    .requireActual<typeof import('child_process')>('child_process')
    .spawnSync(process.execPath, ['-e', load], { encoding: 'utf8', env: { ...process.env, NODE_PATH: '' } });
  expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
});

it('signs a Mac app only after usb is in it', async () => {
  let signedWithUsb = false;
  jest.mocked(execFileSync).mockImplementation(() => {
    signedWithUsb = fs.existsSync(path.join(resources, 'node_modules/usb/index.js'));
    return Buffer.from('');
  });
  await pack('darwin', 'arm64');
  expect(spawnSync).toHaveBeenCalled();
  expect(signedWithUsb).toBe(true);
});

it('refuses a package without a binary for its platform', async () => {
  await expect(pack('win32', 'arm64')).rejects.toThrow(/usb/);
});

describe('the check of a packed app', () => {
  const check = () => require('../tools/usb-runtime.cjs').verifyUsbRuntime(resources, 'linux', 'x64');
  const binary = () => path.join(resources, 'node_modules/@node-usb/usb-linux-x64-gnu/usb.linux-x64-gnu.node');

  beforeEach(() => pack('linux', 'x64'));

  it('accepts a complete one', () => expect(check).not.toThrow());

  it('refuses a missing binary', () => {
    fs.rmSync(binary());
    expect(check).toThrow(/usb/);
  });

  it('refuses a binary built for another processor', () => {
    const arm = require.resolve('@node-usb/usb-linux-arm64-gnu/package.json', { paths: [root] });
    fs.copyFileSync(path.join(path.dirname(arm), 'usb.linux-arm64-gnu.node'), binary());
    expect(check).toThrow(/linux x64/);
  });

  it('refuses a second binary', () => {
    fs.cpSync(path.dirname(binary()), path.join(resources, 'node_modules/@node-usb/other'), { recursive: true });
    expect(check).toThrow(/exactly/);
  });
});

it('pins every native package to the version of usb', () => {
  const { devDependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { version } = require(path.join(root, 'node_modules/usb/package.json'));
  for (const [, , native] of TARGETS) expect(devDependencies[`@node-usb/${native}`]).toBe(version);
});
