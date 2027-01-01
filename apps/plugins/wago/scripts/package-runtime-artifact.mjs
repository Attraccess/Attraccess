#!/usr/bin/env node
// Build-owned offline assets; the server supplies these outside the npm plugin archive.
// node scripts/package-runtime-artifact.mjs --image-archive image.tar --image ghcr.io/attraccess/wago-cc100-runtime@sha256:… --version 0.1.0 --out ./release
import { header } from './runtime-tar-header.mjs';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { open, mkdir, mkdtemp, readFile, rename, rm, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const { values } = parseArgs({
  options: Object.fromEntries(
    ['image-archive', 'image', 'version', 'out', 'hardware-profile', 'build-id', 'image-id'].map((name) => [
      name,
      { type: 'string' },
    ]),
  ),
});
const hardwareProfile = values['hardware-profile'] ?? 'cc100-751-9301-fw31-digital-v1';
if (
  (values['build-id'] || values['image-id']) &&
  (!/^[a-f0-9]{40}$/.test(values['build-id'] ?? '') || !/^sha256:[a-f0-9]{64}$/.test(values['image-id'] ?? ''))
) {
  throw new Error('Build-owned assets require a commit --build-id and Docker config digest --image-id');
}
if (
  !['image-archive', 'image', 'version', 'out'].every((name) => values[name]) ||
  !['cc100-751-9301-fw31-digital-v1', 'cc100-751-9301-fw31-digital-rtu-v1'].includes(hardwareProfile) ||
  !/^ghcr\.io\/attraccess\/wago-cc100-runtime(?::[A-Za-z0-9_.-]+)?@sha256:[a-f0-9]{64}$/.test(values.image) ||
  values.image.length > 300 ||
  !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(values.version) ||
  values.version.length > 80
) {
  throw new Error('Supply --image-archive, digest-pinned --image, --version, and --out');
}
// The runtime's own manifest names the variants its onboard IO adapters drive.
const runtimeManifest = JSON.parse(
  await readFile(join(dirname(fileURLToPath(import.meta.url)), '../cc100-runtime/manifest.json'), 'utf8'),
);
const models = runtimeManifest.hardware?.models;
if (!Array.isArray(models) || !models.length) throw new Error('cc100-runtime/manifest.json names no hardware models');
const manifest = {
  schemaVersion: 1,
  runtime: 'attraccess-wago-cc100',
  runtimeVersion: values.version,
  protocolVersion: '1.0.0',
  image: values.image,
  hardware: {
    models,
    platform: 'linux/arm/v7',
    firmwareBaseline: '31',
    profile: hardwareProfile,
  },
};
const output = resolve(values.out);
await mkdir(output, { recursive: true });
const stage = await mkdtemp(join(output, '.packaging-'));
const filename = 'wago-cc100-runtime.tar';

try {
  const archive = await open(values['image-archive'], constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await archive.stat();
    if (!info.isFile() || !info.size || info.size > 512 * 1024 * 1024 - 32768)
      throw new Error('Invalid or oversized image archive');
    const magic = Buffer.alloc(2);
    await archive.read(magic, 0, magic.length, 0);
    if (magic.equals(Buffer.from([0x1f, 0x8b]))) throw new Error('Supply an uncompressed Docker image archive');
    // Compress before writing the outer header, whose size must be exact. gzip
    // -n omits source filename and timestamp; the CLI's -9 output is smaller
    // than Node's zlib output for this image and fits the controller's preflight.
    const compressedPath = join(stage, 'compressed-image');
    let sourceBytes = 0;
    const gzip = spawn('gzip', ['-n', '-9', '-c'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const finished = new Promise((resolvePromise, reject) => {
      gzip.once('error', () => reject(new Error('Runtime compression could not start')));
      gzip.once('exit', (code) => (code === 0 ? resolvePromise() : reject(new Error('Runtime compression failed'))));
    });
    try {
      await Promise.all([
        pipeline(
          archive.createReadStream({ autoClose: false }),
          new Transform({
            transform(chunk, _encoding, callback) {
              sourceBytes += chunk.length;
              callback(sourceBytes <= info.size ? null : new Error('Image changed during packaging'), chunk);
            },
          }),
          gzip.stdin,
        ),
        pipeline(gzip.stdout, createWriteStream(compressedPath, { flags: 'wx', mode: 0o600 })),
        finished,
      ]);
    } catch (error) {
      gzip.kill();
      throw error;
    }
    if (sourceBytes !== info.size || (await archive.stat()).size !== info.size)
      throw new Error('Image changed during packaging');
    // An archive whose layers are compressed already gains nothing from a second pass, which the controller would
    // still have to undo.
    const keepSource = (await stat(compressedPath)).size > info.size * 0.95;
    const memberPath = keepSource ? values['image-archive'] : compressedPath;
    const compressed = await open(memberPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const compressedInfo = await compressed.stat();
      if (!compressedInfo.size || compressedInfo.size > 512 * 1024 * 1024 - 32768)
        throw new Error('Invalid or oversized compressed image archive');
      const tar = await open(join(stage, filename), 'wx', 0o600);
      try {
        async function write(data) {
          let offset = 0;
          while (offset < data.length) offset += (await tar.write(data, offset, data.length - offset)).bytesWritten;
        }
        await write(header('image.tar', compressedInfo.size));
        let bytes = 0;
        for await (const chunk of compressed.createReadStream({ autoClose: false })) {
          bytes += chunk.length;
          if (bytes > compressedInfo.size) throw new Error('Compressed image changed during packaging');
          await write(chunk);
        }
        if (bytes !== compressedInfo.size) throw new Error('Compressed image changed during packaging');
        await write(Buffer.alloc((512 - (compressedInfo.size % 512)) % 512));
        for (const [name, text] of [
          ['image-reference', `${values.image}\n`],
          ['manifest.json', `${JSON.stringify(manifest)}\n`],
        ]) {
          const data = Buffer.from(text);
          await write(header(name, data.length));
          await write(data);
          await write(Buffer.alloc((512 - (data.length % 512)) % 512));
        }
        await write(Buffer.alloc(1024));
        await tar.sync();
      } finally {
        await tar.close();
      }
    } finally {
      await compressed.close();
    }
    await rm(compressedPath);
  } finally {
    await archive.close();
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(stage, filename))) hash.update(chunk);
  const digest = hash.digest('hex');
  const checksum = await open(join(stage, `${filename}.sha256`), 'wx', 0o600);
  try {
    await checksum.writeFile(`${digest}  ${filename}\n`);
    await checksum.sync();
  } finally {
    await checksum.close();
  }
  if (values['build-id']) {
    await writeFile(
      join(stage, 'release.json'),
      JSON.stringify({
        schemaVersion: 1,
        buildId: values['build-id'],
        imageId: values['image-id'],
        bundleBytes: (await stat(join(stage, filename))).size,
        bundleSha256: digest,
        manifest,
      }) + '\n',
      { flag: 'wx', mode: 0o644 },
    );
    // CI and local dev use the same fixed directory. Never replace assets in place
    // while a server is running; a deployed build owns them for its lifetime.
    const target = join(output, 'cc100-build');
    const backup = await mkdtemp(join(output, '.previous-build-'));
    const previous = join(backup, 'assets');
    let replaced = false;
    let published = false;
    try {
      try {
        await rename(target, previous);
        replaced = true;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      try {
        await rename(stage, target);
        published = true;
      } catch (error) {
        if (replaced) {
          await rename(previous, target);
          replaced = false;
        }
        throw error;
      }
    } finally {
      if (published || !replaced) await rm(backup, { recursive: true, force: true });
    }
  } else {
    await rename(stage, join(output, `cc100-${values.version}-${Date.now()}`));
  }
  process.stdout.write('Runtime release packaged successfully.\n');
} finally {
  await rm(stage, { recursive: true, force: true });
}
