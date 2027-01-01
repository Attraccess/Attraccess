// Runs as appuser in the runtime stage of the root Dockerfile and fails the image build when the slim image
// lacks something the server needs, or ships something that was removed on purpose.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';

// Compiled into main.js; the plugin loader hands plugins that instance (see HOST_BUNDLED_MODULES in the API).
const hostBundled = new Set(['@attraccess/plugins-backend-sdk']);

export const devOnlyPackages = [
  '@nestjs/schematics',
  '@nestjs/testing',
  '@typescript/typescript-linux-arm64',
  '@typescript/typescript-linux-x64',
  '@typescript/typescript6',
  'identity-obj-proxy',
  'swagger-typescript-api',
  'typescript',
];
// Not a dependency of the API itself, but runtime packages (the mailer, mjml) bring their own copy.
export const transitiveOnlyPackages = ['glob'];

// The WAGO plugin spawns the OpenSSH tools (apps/plugins/wago/backend: runtime/managed/transport/ssh.ts,
// ssh/session.ts, ssh/host-identity.ts). The rest: entrypoint.sh and the monitoring-init command of
// coolify.docker-compose.yml and docker-compose.balena.yml with the monitoring/grafana/*.sh it runs.
export const requiredCommands = [
  'ssh',
  'ssh-agent',
  'ssh-add',
  'ssh-keygen',
  'ssh-keyscan',
  'gosu',
  'sh',
  'sleep',
  'cp',
  'rm',
  'sed',
  'awk',
  'comm',
  'sort',
  'mktemp',
  'mkdir',
  'dirname',
  'stat',
  'id',
  'chown',
];

const requiredFiles = ['/etc/ssl/certs/ca-certificates.crt', '/usr/share/zoneinfo/Europe/Berlin'];

// Leftovers the image used to ship: the swagger build (a second copy of the API assets), library builds,
// and the Python-linked GDB variants, which cannot run without libpython.
export function shippedLeftovers(distDirectory = '/app/dist', gdbDirectory = '/opt/esp-gdb') {
  const found = ['apps/api-swagger', 'libs']
    .map((entry) => path.join(distDirectory, entry))
    .filter((entry) => fs.existsSync(entry));
  for (const toolchain of fs.existsSync(gdbDirectory) ? fs.readdirSync(gdbDirectory) : []) {
    const bin = path.join(gdbDirectory, toolchain, 'bin');
    if (!fs.existsSync(bin)) continue;
    found.push(
      ...fs
        .readdirSync(bin)
        .filter((file) => /-gdb-3\./.test(file))
        .map((file) => path.join(bin, file)),
    );
  }
  return found;
}

/** Every package a bundle requires by name, without Node built-ins, relative paths and bundled libraries. */
export function requiredPackages(source) {
  const names = new Set();
  for (const line of source.split('\n')) {
    if (/^\s*(\/\/|\/?\*)/.test(line)) continue;
    for (const [, , name] of line.matchAll(/(?<![.\w])require\(\s*(["'])([^"'\n]+)\1\s*\)/g)) {
      if (!isBuiltin(name) && !/^[./]/.test(name) && !hostBundled.has(name)) names.add(name);
    }
  }
  return [...names].sort();
}

export function unresolvablePackages(entryFile) {
  const { resolve } = createRequire(entryFile);
  const names = requiredPackages(fs.readFileSync(entryFile, 'utf8'));
  if (!names.length) throw new Error(`No package requires found in ${entryFile}, so none were checked`);
  return names.filter((name) => {
    try {
      resolve(name);
      return false;
    } catch {
      return true;
    }
  });
}

/** Direct dependencies, plus pnpm's store (which also holds the transitive ones) for the development-only packages. */
export function installedDevOnlyPackages(modulesDirectory) {
  const store = path.join(modulesDirectory, '.pnpm');
  const stored = fs.existsSync(store) ? fs.readdirSync(store) : [];
  const direct = (name) => fs.existsSync(path.join(modulesDirectory, name));
  return [
    ...devOnlyPackages.filter(
      (name) => direct(name) || stored.some((entry) => entry.startsWith(`${name.replace('/', '+')}@`)),
    ),
    ...transitiveOnlyPackages.filter(direct),
  ];
}

export function missingCommands(commands, searchPath = process.env.PATH ?? '') {
  return commands.filter(
    (command) =>
      !searchPath.split(path.delimiter).some((directory) => {
        try {
          fs.accessSync(path.join(directory, command), fs.constants.X_OK);
          return true;
        } catch {
          return false;
        }
      }),
  );
}

/** What the image keeps of onnxruntime-node: the core library of its own platform and the binding that loads it. */
export const onnxruntimeCoreFiles = ['libonnxruntime.so.1', 'onnxruntime_binding.node'];

/**
 * What is wrong with onnxruntime-node (the model that finds the main object of a resource picture) after the
 * Dockerfile pruned it to this platform: no bin/napi-v* folder at all (its layout changed), a core file missing, or
 * anything else left (other operating systems, architectures, GPU providers).
 */
export function onnxruntimeProblems(binDirectory, platform = process.platform, arch = process.arch) {
  const builds = fs.existsSync(binDirectory)
    ? fs.readdirSync(binDirectory).filter((entry) => /^napi-v\d+$/.test(entry))
    : [];
  if (!builds.length) return [`no napi-v* folder in ${binDirectory}`];
  const problems = [];
  for (const build of builds) {
    const napi = path.join(binDirectory, build);
    for (const entry of fs.readdirSync(napi)) {
      if (entry !== platform) {
        problems.push(`left over: ${path.join(napi, entry)}`);
        continue;
      }
      for (const other of fs.readdirSync(path.join(napi, entry))) {
        if (other !== arch) problems.push(`left over: ${path.join(napi, entry, other)}`);
      }
    }
    const own = path.join(napi, platform, arch);
    const present = fs.existsSync(own) ? fs.readdirSync(own) : [];
    for (const file of onnxruntimeCoreFiles) {
      if (!present.includes(file)) problems.push(`missing: ${path.join(own, file)}`);
    }
    for (const file of present) {
      if (!onnxruntimeCoreFiles.includes(file)) problems.push(`left over: ${path.join(own, file)}`);
    }
  }
  return problems;
}

/**
 * matter.js and the Matter plugin never ship in the core image (ATT-1000): the plugin comes from the marketplace and
 * matter.js runs in the Matter sidecar image. Lists every `@matter/*` package and every copy of the Matter plugin
 * under the given node_modules folders (pnpm's store included) and plugin folders.
 */
export function matterInImage({ modulesDirectories = [], pluginDirectories = [] } = {}) {
  const found = [];
  const list = (directory) => (fs.existsSync(directory) ? fs.readdirSync(directory) : []);
  for (const modules of modulesDirectories) {
    if (list(modules).includes('@matter')) found.push(path.join(modules, '@matter'));
    if (list(path.join(modules, '@attraccess')).includes('plugin-matter')) {
      found.push(path.join(modules, '@attraccess', 'plugin-matter'));
    }
    for (const entry of list(path.join(modules, '.pnpm'))) {
      if (entry.startsWith('@matter+') || entry.startsWith('@attraccess+plugin-matter@')) {
        found.push(path.join(modules, '.pnpm', entry));
      }
    }
  }
  for (const plugins of pluginDirectories) {
    for (const entry of list(plugins)) {
      if (/(^|[-_@+/])plugin-matter($|@)|^matter$/.test(entry)) found.push(path.join(plugins, entry));
    }
  }
  return found;
}

// The committed TEST license key pair (public and worthless): the public key (apps/api/src/license/
// test-only-worthless-license-public-key.ts) and the seed (scripts/dev/test-license/test-only-worthless-license-seed.mjs).
// Only development builds of the API may contain them; verify-server-image.test.mjs keeps these copies in step.
export const testLicenseKeyMaterial = [
  'RyudBAghCeF_A7M5Lx40iRq3sEuQ5R4CnDOLUMhbedY',
  'Q2EyaifTGZyNtj2l7rBEr89A5u1taJpBw9zIYtA_wbE',
];

/**
 * Every built JavaScript file (and source map) under `directory` that contains the TEST license key or its seed: an
 * image with one of them would accept TEST-signed license keys. node_modules folders are skipped, as only our own
 * bundles can carry them.
 */
export function filesWithTestLicenseKeys(directory = '/app/dist', needles = testLicenseKeyMaterial) {
  const found = [];
  const visit = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') visit(file);
      } else if (entry.isFile() && /\.(c|m)?js(\.map)?$/.test(entry.name)) {
        const content = fs.readFileSync(file, 'utf8');
        if (needles.some((needle) => content.includes(needle))) found.push(file);
      }
    }
  };
  if (fs.existsSync(directory)) visit(directory);
  return found;
}

function assertNone(problem, found) {
  if (found.length) throw new Error(`${problem}: ${found.join(', ')}`);
}

function loadNativeAddons(apiDirectory) {
  const apiRequire = createRequire(path.join(apiDirectory, 'main.js'));
  apiRequire('bcrypt').hashSync('probe', 4);
  apiRequire('sharp'); // loads libvips
  const Database = apiRequire('better-sqlite3');
  new Database(':memory:').close();
  // A dependency of the mailer, so load the copy the mailer resolves.
  const mailer = fs.realpathSync(apiRequire.resolve('@nestjs-modules/mailer'));
  createRequire(mailer)('@css-inline/css-inline').inline('<p>probe</p>');
  loadOnnxruntime(apiDirectory, apiRequire);
}

/** Pruned to this platform, and able to load the bundled model: a child process, as the session is created async. */
function loadOnnxruntime(apiDirectory, apiRequire) {
  const bin = path.join(path.dirname(fs.realpathSync(apiRequire.resolve('onnxruntime-node/package.json'))), 'bin');
  assertNone('onnxruntime-node is not pruned to the core library of this platform', onnxruntimeProblems(bin));
  const model = path.join(apiDirectory, 'assets', 'models', 'u2netp', 'u2netp.onnx');
  execFileSync(
    process.execPath,
    [
      '-e',
      'require("onnxruntime-node").InferenceSession.create(process.argv[1]).catch((error) => { console.error(error); process.exit(1); })',
      model,
    ],
    { cwd: apiDirectory, stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

export function main(apiDirectory = '/app/dist/apps/api') {
  assertNone('Packages required by main.js do not resolve', unresolvablePackages(path.join(apiDirectory, 'main.js')));
  assertNone(
    'Development-only packages are installed',
    installedDevOnlyPackages(path.join(apiDirectory, 'node_modules')),
  );
  loadNativeAddons(apiDirectory);
  assertNone('Commands missing from PATH', missingCommands(requiredCommands));
  assertNone(
    'Files missing',
    requiredFiles.filter((file) => !fs.existsSync(file)),
  );
  assertNone('Removed build output or tools are back', shippedLeftovers());
  assertNone(
    'The TEST license key or its seed is in the image (only development builds may accept TEST keys)',
    filesWithTestLicenseKeys(),
  );
  assertNone(
    'matter.js or the Matter plugin is in the core image (they ship as the plugin and the matter-sidecar image)',
    matterInImage({
      modulesDirectories: [path.join(apiDirectory, 'node_modules')],
      pluginDirectories: [process.env.PLUGIN_DIR ?? '/app/storage/plugins'],
    }),
  );
  for (const [variable, args] of [
    ['ESP_COREDUMP_CMD', ['--help']],
    ['ESP_COREDUMP_XTENSA_GDB', ['--version']],
    ['ESP_COREDUMP_RISCV_GDB', ['--version']],
  ]) {
    if (!process.env[variable]) throw new Error(`${variable} is not set`);
    execFileSync(process.env[variable], args, { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  process.stdout.write('Server image verified.\n');
}

/**
 * CI runs this part alone on the production build (`--test-license-keys dist/apps/api`), before any image exists. A
 * folder without the API bundle fails: a check that scanned nothing must not pass.
 */
export function verifyNoTestLicenseKeys(directory) {
  if (!directory || !fs.existsSync(path.join(directory, 'main.js'))) {
    throw new Error(
      `No API build to check for the TEST license key: ${directory ?? '(no folder given)'}/main.js is missing`,
    );
  }
  assertNone(
    'The TEST license key or its seed is in the build (only development builds may accept TEST keys)',
    filesWithTestLicenseKeys(directory),
  );
  process.stdout.write(`No TEST license key in ${directory}.\n`);
}

if (import.meta.main) {
  const only = process.argv.indexOf('--test-license-keys');
  if (only === -1) main();
  else verifyNoTestLicenseKeys(process.argv[only + 1]);
}
