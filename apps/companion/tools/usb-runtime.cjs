// Puts the `usb` module into a packed app and checks it.
//
// The bundle keeps `usb` external and electron-builder packs no node_modules, so it is copied next to app.asar, where
// Node still finds it and the native file can be loaded. usb ships no binaries itself: each platform's is in its own
// package, and pnpm only installs the host's. The five we ship are devDependencies of the workspace, so that any host
// can pack any target with exactly the versions and hashes of the lockfile.
//
// As a script, to check a packed app: node usb-runtime.cjs <resources-dir> <linux|darwin|win32> <x64|arm64>
const fs = require('node:fs');
const path = require('node:path');

const NATIVE = {
  'linux-x64': 'usb-linux-x64-gnu',
  'linux-arm64': 'usb-linux-arm64-gnu',
  'darwin-x64': 'usb-darwin-x64',
  'darwin-arm64': 'usb-darwin-arm64',
  'win32-x64': 'usb-win32-x64-msvc',
};

// Magic number, and where and what the processor type is in the header of a native file.
const FORMATS = {
  linux: { magic: '7f454c46', machine: (b) => b.readUInt16LE(18), x64: 0x3e, arm64: 0xb7 },
  darwin: { magic: 'cffaedfe', machine: (b) => b.readUInt32LE(4), x64: 0x01000007, arm64: 0x0100000c },
  win32: { magic: '4d5a', machine: (b) => b.readUInt16LE(b.readUInt32LE(0x3c) + 4), x64: 0x8664, arm64: 0xaa64 },
};

function nativeName(platform, arch) {
  const name = NATIVE[`${platform}-${arch}`];
  if (!name) throw new Error(`no usb binary is shipped for ${platform} ${arch}`);
  return name;
}

/** The files the app needs, relative to its node_modules folder. */
function runtimeFiles(platform, arch) {
  const name = nativeName(platform, arch);
  return [
    'usb/package.json',
    'usb/index.js',
    'usb/dist/index.js',
    `@node-usb/${name}/package.json`,
    `@node-usb/${name}/${name.replace('usb-', 'usb.')}.node`,
  ];
}

function installedPackage(name) {
  return path.dirname(require.resolve(`${name}/package.json`));
}

function copyUsbRuntime(resourcesDir, platform, arch) {
  const native = `@node-usb/${nativeName(platform, arch)}`;
  const sources = { usb: installedPackage('usb'), [native]: installedPackage(native) };
  const version = (dir) => require(path.join(dir, 'package.json')).version;
  if (version(sources.usb) !== version(sources[native])) {
    throw new Error(`${native} must have the version of usb, ${version(sources.usb)}: update it in package.json`);
  }
  for (const file of runtimeFiles(platform, arch)) {
    const [owner] = Object.keys(sources).filter((pkg) => file.startsWith(`${pkg}/`));
    const target = path.join(resourcesDir, 'node_modules', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(sources[owner], file.slice(owner.length + 1)), target);
  }
}

/** Throws unless the app holds usb with exactly the binary of its platform. */
function verifyUsbRuntime(resourcesDir, platform, arch) {
  const base = path.join(resourcesDir, 'node_modules');
  const expected = runtimeFiles(platform, arch);
  const missing = expected.filter((file) => !fs.existsSync(path.join(base, file)));
  if (missing.length) throw new Error(`usb is incomplete in ${resourcesDir}, missing: ${missing.join(', ')}`);

  const binaries = fs.readdirSync(resourcesDir, { recursive: true }).filter((file) => file.endsWith('.node'));
  if (binaries.length !== 1) {
    throw new Error(`${resourcesDir} must hold exactly one usb binary, found: ${binaries.join(', ')}`);
  }
  const file = path.join(base, expected.at(-1));
  const header = fs.readFileSync(file);
  const format = FORMATS[platform];
  if (
    !header.toString('hex', 0, format.magic.length / 2).startsWith(format.magic) ||
    format.machine(header) !== format[arch]
  ) {
    throw new Error(`the usb binary ${file} is not built for ${platform} ${arch}`);
  }
}

module.exports = { copyUsbRuntime, verifyUsbRuntime };

if (require.main === module) {
  const [resourcesDir, platform, arch] = process.argv.slice(2);
  verifyUsbRuntime(resourcesDir, platform, arch);
  process.stdout.write(`OK ${resourcesDir}: usb for ${platform} ${arch}\n`);
}
