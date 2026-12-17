import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import { createServer } from 'node:http';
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

const tar = createRequire(join(patchedCopy('node-gyp'), 'package.json'))('tar');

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

test('patched node-gyp downloads, verifies and extracts the Node headers', async () => {
  const version = '99.0.0';
  const archive = readFileSync(
    await tarball('headers.tar.gz', {
      [`node-v${version}/include/node/node.h`]: '// node.h',
      [`node-v${version}/include/node/README.md`]: 'not a header',
    }),
  );
  let checksum = createHash('sha256').update(archive).digest('hex');
  const server = createServer((request, response) => {
    if (request.url.endsWith('SHASUMS256.txt')) return response.end(`${checksum}  node-v${version}-headers.tar.gz\n`);
    if (request.url.endsWith('-headers.tar.gz')) return response.end(archive);
    response.statusCode = 404;
    return response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const distUrl = `http://127.0.0.1:${server.address().port}`;
  const install = (devdir) =>
    run(
      process.execPath,
      [
        join(patchedCopy('node-gyp'), 'bin/node-gyp.js'),
        'install',
        `--target=${version}`,
        `--dist-url=${distUrl}`,
        `--devdir=${devdir}`,
      ],
      // The outer package manager's settings (npm_config_*) must not choose the version or the dist URL.
      { env: { PATH: process.env.PATH, HOME: scratch } },
    );
  try {
    const devdir = join(scratch, 'devdir');
    await install(devdir);
    assert.equal(readFileSync(join(devdir, version, 'include/node/node.h'), 'utf8'), '// node.h');
    assert.equal(existsSync(join(devdir, version, 'include/node/README.md')), false);

    checksum = '0'.repeat(64);
    await assert.rejects(install(join(scratch, 'tampered')), /checksum/);
  } finally {
    server.close();
  }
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
