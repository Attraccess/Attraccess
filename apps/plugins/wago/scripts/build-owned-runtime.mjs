#!/usr/bin/env node
// --build compiles the ARMv7 image first. CI passes the archive it exported with --image-archive.
// Local dev and CI use the same packaging path; no registry or admin import is needed.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { savedImageIdentity } from './docker-image-identity.mjs';

const { values } = parseArgs({ options: { build: { type: 'boolean' }, 'image-archive': { type: 'string' } } });
if (!values.build === !values['image-archive']) throw new Error('Supply either --build or --image-archive');

const buildId = process.env.CC100_BUILD_ID ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(buildId)) throw new Error('CC100_BUILD_ID must be a full commit SHA');
const image = `ghcr.io/attraccess/wago-cc100-runtime:${buildId}`;
const manifest = JSON.parse(await readFile('apps/plugins/wago/cc100-runtime/manifest.json', 'utf8'));
const stage = await mkdtemp(join(tmpdir(), 'cc100-build-'));
try {
  const archive = values['image-archive'] ?? join(stage, 'image.tar');
  if (values.build) {
    const nodeVersion = (await readFile('.nvmrc', 'utf8')).trim();
    execFileSync(
      'docker',
      [
        'buildx',
        'build',
        '--platform',
        'linux/arm/v7',
        '--provenance=false',
        '--build-arg',
        `NODE_VERSION=${nodeVersion}`,
        // The controller unpacks zstd layers in two thirds of the time gzip takes. Keep in step with the build-cc100-runtime action.
        '--output',
        `type=docker,dest=${archive},compression=zstd,compression-level=19,force-compression=true`,
        '-t',
        image,
        '-f',
        'apps/plugins/wago/cc100-runtime/Dockerfile',
        '.',
      ],
      { stdio: 'inherit' },
    );
  }
  const imageId = savedImageIdentity(archive, image);
  // The offline reference is pinned by Docker config identity. It is never pulled
  // from a registry; the host verifies docker load against release.json.imageId.
  execFileSync(
    process.execPath,
    [
      'apps/plugins/wago/scripts/package-runtime-artifact.mjs',
      '--image-archive',
      archive,
      '--image',
      `${image}@${imageId}`,
      '--image-id',
      imageId,
      '--build-id',
      buildId,
      '--version',
      manifest.runtimeVersion,
      '--hardware-profile',
      manifest.deployment.hardwareProfile,
      '--out',
      resolve('apps/plugins/wago/runtime-assets'),
    ],
    { stdio: 'inherit' },
  );
} finally {
  await rm(stage, { recursive: true, force: true });
}
