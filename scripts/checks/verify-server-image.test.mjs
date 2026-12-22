import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  devOnlyPackages,
  filesWithTestLicenseKeys,
  installedDevOnlyPackages,
  matterInImage,
  missingCommands,
  onnxruntimeProblems,
  requiredPackages,
  shippedLeftovers,
  testLicenseKeyMaterial,
  transitiveOnlyPackages,
  unresolvablePackages,
  verifyNoTestLicenseKeys,
} from './verify-server-image.mjs';

let directory;
beforeEach(() => (directory = mkdtempSync(join(tmpdir(), 'verify-server-image-'))));
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function write(file, content = '') {
  mkdirSync(join(directory, file, '..'), { recursive: true });
  writeFileSync(join(directory, file), content);
  return join(directory, file);
}

test('reads package requires and skips built-ins, local paths, comments and bundled libraries', () => {
  const source = [
    'module.exports = require("@scope/pkg/sub.js");',
    "const a = require('plain');",
    'module.exports = require("node:fs");',
    'module.exports = require("path");',
    'require("./local"); require("/absolute");',
    "// A plugin does require('only-in-a-comment')",
    " * require('only-in-a-block-comment')",
    "require('@attraccess/plugins-backend-sdk')",
    'this.require("method-call"); require(permission, `x`);',
  ].join('\n');
  assert.deepEqual(requiredPackages(source), ['@scope/pkg/sub.js', 'plain']);
});

test('reports a required package that is not installed next to the bundle', () => {
  write('node_modules/present/index.js');
  const entry = write('main.js', 'require("present"); require("absent-package-for-test");');
  assert.deepEqual(unresolvablePackages(entry), ['absent-package-for-test']);
});

// A changed bundle format would otherwise leave an empty list, which resolves trivially.
test('fails when the bundle yields no package requires to check', () => {
  const entry = write('main.js', 'import("present"); require("./local"); require("node:fs");');
  assert.throws(() => unresolvablePackages(entry), /No package requires found/);
});

test('finds development-only packages as direct and as transitive dependencies', () => {
  write('node_modules/glob/package.json');
  write('node_modules/.pnpm/@nestjs+testing@12.0.0_peer/package.json');
  write('node_modules/.pnpm/glob-parent@6.0.2/package.json');
  write('node_modules/.pnpm/@nestjs+swagger@12.0.0/package.json');
  write('node_modules/.pnpm/glob@14.0.0/package.json');
  assert.deepEqual(installedDevOnlyPackages(join(directory, 'node_modules')), ['@nestjs/testing', 'glob']);
});

test('allows glob only as a dependency of a runtime package', () => {
  write('node_modules/.pnpm/glob@14.0.0/package.json');
  assert.deepEqual(installedDevOnlyPackages(join(directory, 'node_modules')), []);
});

test('requires commands to be executable on the search path', () => {
  chmodSync(write('bin/tool'), 0o755);
  chmodSync(write('bin/plain-file'), 0o644);
  assert.deepEqual(missingCommands(['tool', 'plain-file', 'nowhere'], join(directory, 'bin')), [
    'plain-file',
    'nowhere',
  ]);
});

test('finds removed build output and Python-linked GDB variants', () => {
  write('dist/apps/api/main.js');
  write('dist/apps/api-swagger/main.js');
  write('gdb/xtensa-esp-elf-gdb/bin/xtensa-esp32-elf-gdb');
  write('gdb/xtensa-esp-elf-gdb/bin/xtensa-esp-elf-gdb-no-python');
  write('gdb/xtensa-esp-elf-gdb/bin/xtensa-esp-elf-gdb-3.13');
  write('gdb/riscv32-esp-elf-gdb/share/gdb/x');
  assert.deepEqual(shippedLeftovers(join(directory, 'dist'), join(directory, 'gdb')), [
    join(directory, 'dist/apps/api-swagger'),
    join(directory, 'gdb/xtensa-esp-elf-gdb/bin/xtensa-esp-elf-gdb-3.13'),
  ]);
  assert.deepEqual(shippedLeftovers(join(directory, 'nothing'), join(directory, 'nothing')), []);
});

test('finds matter.js and the Matter plugin in the core image (ATT-1000)', () => {
  write('modules/@matter/main/package.json');
  write('modules/@attraccess/plugin-matter/package.json');
  write('modules/@attraccess/plugins-backend-sdk/package.json');
  write('modules/.pnpm/@matter+general@0.18.0/node_modules/x');
  write('modules/.pnpm/@attraccess+plugin-matter@0.5.4/node_modules/x');
  write('modules/.pnpm/@nestjs+core@12.0.0/node_modules/x');
  write('plugins/@attraccess-plugin-matter/package.json');
  write('plugins/plugin-wago/package.json');
  write('plugins/matter/package.json');
  const found = matterInImage({
    modulesDirectories: [join(directory, 'modules')],
    pluginDirectories: [join(directory, 'plugins')],
  });
  assert.deepEqual(found.sort(), [
    join(directory, 'modules/.pnpm/@attraccess+plugin-matter@0.5.4'),
    join(directory, 'modules/.pnpm/@matter+general@0.18.0'),
    join(directory, 'modules/@attraccess/plugin-matter'),
    join(directory, 'modules/@matter'),
    join(directory, 'plugins/@attraccess-plugin-matter'),
    join(directory, 'plugins/matter'),
  ]);
  assert.deepEqual(matterInImage({ modulesDirectories: [join(directory, 'none')], pluginDirectories: [] }), []);
  assert.deepEqual(matterInImage(), []);
});

// The image installs what Nx derives from these manifests. Nx drops root devDependencies from it, but adds a
// root dependency as soon as any workspace file imports it, tests included.
test('development-only packages stay out of the production manifests', () => {
  const read = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
  const root = read('package.json').dependencies;
  const api = read('apps/api/package.json').dependencies;
  assert.deepEqual(
    [...devOnlyPackages, ...transitiveOnlyPackages].filter((name) => name in root || name in api),
    [],
  );
});

// This machine has no /app/dist/apps/api, so a check that really runs has to fail.
test('runs the checks when started through a symlink', () => {
  const link = join(directory, 'verify.mjs');
  symlinkSync(fileURLToPath(new URL('./verify-server-image.mjs', import.meta.url)), link);
  const run = spawnSync(process.execPath, [link], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /main\.js/);
});

test('finds the onnxruntime builds of other platforms, architectures and providers', () => {
  for (const build of ['darwin/arm64', 'win32/x64', 'linux/arm64']) write(`bin/napi-v6/${build}/lib`);
  for (const file of ['libonnxruntime.so.1', 'onnxruntime_binding.node', 'libonnxruntime_providers_cuda.so']) {
    write(`bin/napi-v6/linux/x64/${file}`);
  }
  assert.deepEqual(onnxruntimeProblems(join(directory, 'bin'), 'linux', 'x64').sort(), [
    `left over: ${join(directory, 'bin/napi-v6/darwin')}`,
    `left over: ${join(directory, 'bin/napi-v6/linux/arm64')}`,
    `left over: ${join(directory, 'bin/napi-v6/linux/x64/libonnxruntime_providers_cuda.so')}`,
    `left over: ${join(directory, 'bin/napi-v6/win32')}`,
  ]);
});

test('accepts onnxruntime pruned to the core library, in any napi-v* folder', () => {
  for (const file of ['libonnxruntime.so.1', 'onnxruntime_binding.node']) write(`bin/napi-v8/linux/x64/${file}`);
  assert.deepEqual(onnxruntimeProblems(join(directory, 'bin'), 'linux', 'x64'), []);
});

test('fails when the onnxruntime layout changed or its core library is gone', () => {
  assert.deepEqual(onnxruntimeProblems(join(directory, 'missing'), 'linux', 'x64'), [
    `no napi-v* folder in ${join(directory, 'missing')}`,
  ]);
  write('bin/prebuilds/linux/x64/onnxruntime_binding.node');
  assert.deepEqual(onnxruntimeProblems(join(directory, 'bin'), 'linux', 'x64'), [
    `no napi-v* folder in ${join(directory, 'bin')}`,
  ]);
  write('bin/napi-v6/linux/x64/onnxruntime_binding.node');
  assert.deepEqual(onnxruntimeProblems(join(directory, 'bin'), 'linux', 'x64'), [
    `missing: ${join(directory, 'bin/napi-v6/linux/x64/libonnxruntime.so.1')}`,
  ]);
});

test('finds the TEST license key or seed in built JavaScript and source maps, outside node_modules', () => {
  const [publicKey, seed] = testLicenseKeyMaterial;
  write('apps/api/main.js', `const keys = { development: '${publicKey}' };`);
  write('apps/api/main.js.map', `{"sourcesContent":["${seed}"]}`);
  write('apps/api/clean.js', 'module.exports = 1;');
  write('apps/frontend/assets/index.mjs', `export const seed = '${seed}';`);
  write('apps/api/README.md', publicKey);
  write('apps/api/node_modules/some-package/index.js', publicKey);
  assert.deepEqual(filesWithTestLicenseKeys(directory).sort(), [
    join(directory, 'apps/api/main.js'),
    join(directory, 'apps/api/main.js.map'),
    join(directory, 'apps/frontend/assets/index.mjs'),
  ]);
  assert.deepEqual(filesWithTestLicenseKeys(join(directory, 'missing')), []);
});

test('the build check fails on a folder without the API bundle and on one with the TEST key', () => {
  assert.throws(() => verifyNoTestLicenseKeys(join(directory, 'missing')), /No API build to check/);
  assert.throws(() => verifyNoTestLicenseKeys(undefined), /no folder given/);
  write('apps/api/main.js', 'module.exports = 1;');
  verifyNoTestLicenseKeys(join(directory, 'apps/api'));
  write('apps/api/main.js.map', `{"sourcesContent":["${testLicenseKeyMaterial[0]}"]}`);
  assert.throws(
    () => verifyNoTestLicenseKeys(join(directory, 'apps/api')),
    /TEST license key or its seed is in the build/,
  );
});

test('checks the committed TEST license key pair, not a stale copy', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const publicKeyModule = readFileSync(
    join(root, 'apps/api/src/license/test-only-worthless-license-public-key.ts'),
    'utf8',
  );
  const seedModule = readFileSync(join(root, 'scripts/dev/test-license/test-only-worthless-license-seed.mjs'), 'utf8');
  const [publicKey, seed] = testLicenseKeyMaterial;
  assert.match(publicKeyModule, new RegExp(`TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY = '${publicKey}'`));
  assert.match(seedModule, new RegExp(`TEST_ONLY_WORTHLESS_LICENSE_SEED = '${seed}'`));
});
