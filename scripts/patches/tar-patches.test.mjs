import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

// tar 7 has advisories fixed only in tar 8, whose API is not a Node stream any more. pnpm-workspace.yaml forces tar 8
// on every dependency and patches those that piped into tar 7; these tests run the patched code.
const store = fileURLToPath(new URL('../../node_modules/.pnpm/', import.meta.url));
const lockfile = readFileSync(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'tar-patches-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const run = promisify(execFile);

// The copy that is really linked (a store may still hold older ones): direct dependencies are linked at the root,
// the others in pnpm's hoisting folder.
function patchedCopy(name) {
  const links = [join(store, '../', name), join(store, 'node_modules', name)];
  const directory = realpathSync(links.find((link) => existsSync(link)));
  assert.match(directory, /patch_hash=/, `${name} is not installed patched; check patchedDependencies`);
  return directory;
}

const tar = createRequire(join(patchedCopy('@balena/compose-parser'), 'package.json'))('tar');

async function tarball(name, files) {
  const cwd = mkdtempSync(join(scratch, 'source-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(cwd, path, '..'), { recursive: true });
    writeFileSync(join(cwd, path), content);
  }
  const file = join(scratch, name);
  await tar.create({ file, cwd, gzip: true }, readdirSync(cwd));
  return file;
}

test('the lockfile has no tar older than 8', () => {
  const versions = [...lockfile.matchAll(/^ {2}tar@(\d+)\.[^:(]*:$/gm)].map((match) => Number(match[1]));
  assert.ok(versions.length > 0);
  assert.deepEqual(
    versions.filter((major) => major < 8),
    [],
  );
});

test('patched @balena/compose-parser extracts its downloaded binary', async () => {
  const original = patchedCopy('@balena/compose-parser');
  const { binary } = JSON.parse(readFileSync(join(original, 'package.json'), 'utf8'));
  const archive = await tarball('binary.tar.gz', { [binary.moduleName]: '#!/bin/sh\n' });
  // A copy of the package, so the installed binary stays; its HTTPS download is answered from the local archive.
  const copy = join(scratch, 'compose-parser');
  cpSync(join(original, 'scripts'), join(copy, 'scripts'), { recursive: true });
  cpSync(join(original, 'package.json'), join(copy, 'package.json'));
  mkdirSync(join(copy, 'node_modules'));
  symlinkSync(join(original, '../../tar'), join(copy, 'node_modules/tar'), 'dir');
  const stub = join(scratch, 'https-stub.cjs');
  writeFileSync(
    stub,
    `require('node:https').get = (url, callback) => {
       callback(Object.assign(require('node:fs').createReadStream(${JSON.stringify(archive)}), { statusCode: 200 }));
       return { on() { return this; } };
     };`,
  );

  const { stdout, stderr } = await run(process.execPath, ['--require', stub, join(copy, 'scripts/fetch-binary.js')]);

  assert.match(stdout, /Binary successfully installed/, stderr);
  assert.equal(readFileSync(join(copy, binary.modulePath, binary.moduleName), 'utf8'), '#!/bin/sh\n');
});

test('patched cdxgen extracts an image layer and keeps its filter', async () => {
  const { extractTar } = await import(
    pathToFileURL(join(patchedCopy('@cyclonedx/cdxgen'), 'lib/managers/docker.js')).href
  );
  const layer = await tarball('layer.tar.gz', {
    'app/package.json': '{}',
    'etc/passwd': 'root:x:0:0',
    'app/.wh.removed': '',
  });
  // An absolute path in a layer lands inside the destination.
  const outside = join(scratch, 'absolute.txt');
  writeFileSync(outside, 'absolute');
  const absolute = join(scratch, 'absolute.tar');
  await tar.create({ file: absolute, preservePaths: true }, [outside]);
  rmSync(outside);
  const destination = mkdtempSync(join(scratch, 'layer-'));

  assert.equal(await extractTar(layer, destination, {}), true);
  assert.equal(await extractTar(absolute, destination, {}), true);
  assert.equal(existsSync(outside), false);
  assert.equal(readFileSync(join(destination, outside), 'utf8'), 'absolute');

  assert.equal(readFileSync(join(destination, 'app/package.json'), 'utf8'), '{}');
  assert.equal(existsSync(join(destination, 'etc/passwd')), false);
  assert.equal(existsSync(join(destination, 'app/.wh.removed')), false);
});
