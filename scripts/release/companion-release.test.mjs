// The path of a signed companion release: the signer, the server's asset copy and the asset check of the image.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { describeFiles, main, signRelease } from '../../apps/companion/tools/sign-release.mjs';
import releaseFiles from '../../apps/companion/tools/release-files.json' with { type: 'json' };
import vectors from '../../apps/companion/src/update-signature.vectors.json' with { type: 'json' };
import { validateCompanion } from '../checks/validate-api-assets.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const version = JSON.parse(fs.readFileSync(path.join(repo, 'apps/companion/package.json'), 'utf8')).version;

function throwawayKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ format: 'jwk' }).x,
    // The form the secret has: the whole PEM file, with its trailing newline.
    privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }),
  };
}
const active = throwawayKey();

let root;
let dist;
let assets;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-release-'));
  dist = path.join(root, 'apps/companion/dist');
  assets = path.join(root, 'apps/api/src/assets/companion-app');
  fs.mkdirSync(dist, { recursive: true });
  for (const [from, to] of [
    ['apps/api/copy-companion-into-assets.js', 'apps/api/copy-companion-into-assets.js'],
    ['apps/companion/tools/release-files.json', 'apps/companion/tools/release-files.json'],
    ['apps/companion/package.json', 'apps/companion/package.json'],
  ]) {
    fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
    fs.copyFileSync(path.join(repo, from), path.join(root, to));
  }
  for (const { filename } of releaseFiles) fs.writeFileSync(path.join(dist, filename), `installer ${filename}`);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const copy = () =>
  spawnSync(process.execPath, [path.join(root, 'apps/api/copy-companion-into-assets.js')], { encoding: 'utf8' });
const manifest = () => JSON.parse(fs.readFileSync(path.join(assets, 'companions.json'), 'utf8'));
const sign = () =>
  main([`--dir=${dist}`], {
    env: { COMPANION_SIGNING_PRIVATE_KEY: active.privateKey },
    publicKey: active.publicKey,
  });

test('a signed release travels into the manifest and passes the asset check', () => {
  sign();
  assert.equal(copy().status, 0);
  assert.equal(manifest().version, version);
  assert.ok(manifest().platforms.every((entry) => entry.sha256));
  assert.equal(manifest().signedRelease, fs.readFileSync(path.join(dist, 'companion-release.sig'), 'utf8'));
  validateCompanion(assets, true, { requireSignature: true, publicKeys: [active.publicKey] });
  assert.throws(() => validateCompanion(assets, true, { publicKeys: [throwawayKey().publicKey] }), /bad-signature/);
});

test('without a signature the manifest stays unsigned, which only a publishing build refuses', () => {
  assert.equal(copy().status, 0);
  assert.equal(manifest().signedRelease, undefined);
  validateCompanion(assets, true);
  assert.throws(
    () => validateCompanion(assets, true, { requireSignature: true }),
    /signed Companion release is missing/,
  );
});

test('the copy step refuses a signature that does not describe the bundled files', () => {
  for (const change of [
    () => fs.appendFileSync(path.join(dist, releaseFiles[0].filename), '!'),
    () =>
      fs.writeFileSync(
        path.join(dist, releaseFiles[0].filename),
        `installer ${releaseFiles[0].filename}`.toUpperCase(),
      ),
    () => fs.rmSync(path.join(dist, releaseFiles[1].filename)),
  ]) {
    for (const { filename } of releaseFiles) fs.writeFileSync(path.join(dist, filename), `installer ${filename}`);
    sign();
    change();
    const result = copy();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not match the bundled companion files/);
  }
  for (const { filename } of releaseFiles) fs.writeFileSync(path.join(dist, filename), `installer ${filename}`);
  sign();
  const packageJson = path.join(root, 'apps/companion/package.json');
  fs.writeFileSync(packageJson, JSON.stringify({ version: '99.0.0' }));
  assert.match(copy().stderr, /does not match/);
});

test('the copy step names a signature file it cannot read', () => {
  for (const content of ['', 'not a token']) {
    fs.writeFileSync(path.join(dist, 'companion-release.sig'), content);
    const result = copy();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /companion-release\.sig is not a signed release/);
  }
});

test('signing fails closed and never prints the key', () => {
  const files = describeFiles(dist);
  const release = { ...vectors.release, files };
  const other = throwawayKey();
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'pem', type: 'pkcs8' });
  for (const [privateKey, publicKey, message] of [
    [undefined, active.publicKey, /is not set/],
    ['', active.publicKey, /is not set/],
    ['not a key', active.publicKey, /not a PKCS8 PEM private key/],
    [rsa, active.publicKey, /not an Ed25519 key/],
    [other.privateKey, active.publicKey, /does not verify against the active public key/],
    [active.privateKey, null, /no valid active public key/],
  ]) {
    assert.throws(
      () => signRelease(release, privateKey, publicKey),
      (error) => message.test(error.message) && (!privateKey || !error.message.includes(privateKey)),
    );
  }
  fs.rmSync(path.join(dist, releaseFiles[2].filename));
  assert.throws(sign, /ENOENT/);
});

test('the signer writes the canonical text the app checks', () => {
  const token = signRelease(vectors.release, active.privateKey, active.publicKey);
  assert.equal(Buffer.from(token.split('.')[0], 'base64url').toString(), vectors.canonical);
  assert.equal(vectors.release.files[0].sha256, createHash('sha256').update('abc').digest('hex'));
});

test('the signer run from the command line fails without a key', () => {
  const result = spawnSync(
    process.execPath,
    [path.join(repo, 'apps/companion/tools/sign-release.mjs'), `--dir=${dist}`],
    {
      encoding: 'utf8',
      env: { ...process.env, COMPANION_SIGNING_PRIVATE_KEY: '' },
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Signing failed: COMPANION_SIGNING_PRIVATE_KEY is not set/);
  assert.ok(!fs.existsSync(path.join(dist, 'companion-release.sig')));
});
