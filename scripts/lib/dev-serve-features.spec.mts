import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverPlugins,
  ensureMatterToken,
  licenseServerOffByDefault,
  loadChoices,
  NO_FEATURES,
  pluginsToInstall,
  preparationSteps,
  readDotenvValue,
  saveChoices,
} from './dev-serve-features.mts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'attraccess-dev-serve-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('dev-serve features', () => {
  it('discovers plugin directories that have an install-dev target', () => {
    expect(discoverPlugins(dir)).toEqual([]);
    const project = (name: string, targets: Record<string, unknown>) => {
      mkdirSync(join(dir, 'apps/plugins', name), { recursive: true });
      writeFileSync(join(dir, 'apps/plugins', name, 'project.json'), JSON.stringify({ targets }));
    };
    project('wago', { 'install-dev': {} });
    project('matter', { 'install-dev': {} });
    project('scripts', { lint: {} });
    mkdirSync(join(dir, 'apps/plugins/empty'));
    writeFileSync(join(dir, 'apps/plugins/README.md'), '');
    mkdirSync(join(dir, 'apps/plugins/broken'));
    writeFileSync(join(dir, 'apps/plugins/broken/project.json'), '{ "targets": ');
    expect(discoverPlugins(dir)).toEqual(['matter', 'wago']);
  });

  it('installs the Matter plugin with the sidecar and prepares assets before plugins', () => {
    expect(preparationSteps(NO_FEATURES)).toEqual([]);
    expect(pluginsToInstall({ ...NO_FEATURES, matter: true, slicer: false, plugins: ['wago', 'matter'] })).toEqual([
      'matter',
      'wago',
    ]);
    expect(pluginsToInstall({ ...NO_FEATURES, slicer: true })).toEqual(['printers']);
    expect(preparationSteps({ ...NO_FEATURES, kiosk: true, attractap: true, matter: true, plugins: ['wago'] })).toEqual(
      [
        ['run-many', '-t', 'prepare-all-assets', '--projects=api'],
        ['run-many', '-t', 'install-dev', '--projects=plugin-matter,plugin-wago'],
      ],
    );
    expect(preparationSteps({ ...NO_FEATURES, kiosk: true })[0]).toContain('prepare-kiosk-assets');
    expect(preparationSteps({ ...NO_FEATURES, attractap: true })[0]).toContain('prepare-attractap-assets');
  });

  it('rebuilds the WAGO runtime before installing its plugin', () => {
    expect(preparationSteps({ ...NO_FEATURES, wagoRuntime: true })).toEqual([
      ['run-many', '-t', 'install-runtime-dev', '--projects=plugin-wago'],
      ['run-many', '-t', 'install-dev', '--projects=plugin-wago'],
    ]);
  });

  it('reads dotenv values, ignoring other names, comments and empty values', () => {
    const text = '# MATTER=x\nOTHER=1\nexport MATTER = "quoted" \nEMPTY=\n';
    expect(readDotenvValue(text, 'MATTER')).toBe('quoted');
    expect(readDotenvValue(text, 'EMPTY')).toBeUndefined();
    expect(readDotenvValue(text, 'MISSING')).toBeUndefined();
  });

  it('keeps one sidecar token: from the environment, from .env, or newly appended to .env', () => {
    const envFile = join(dir, '.env');
    expect(ensureMatterToken(envFile, { MATTER_SIDECAR_AUTH_TOKEN: 'from-env' })).toBe('from-env');
    writeFileSync(envFile, 'DATABASE_URL=postgres://x');
    const token = ensureMatterToken(envFile, {});
    expect(token).toMatch(/^[A-Za-z0-9+/=]{64}$/);
    const text = readFileSync(envFile, 'utf8');
    expect(text.startsWith('DATABASE_URL=postgres://x\n\n# Matter sidecar')).toBe(true);
    expect(ensureMatterToken(envFile, {})).toBe(token);
    expect(readFileSync(envFile, 'utf8')).toBe(text);
    rmSync(envFile);
    expect(ensureMatterToken(envFile, {})).toMatch(/^[A-Za-z0-9+/=]{64}$/);
  });

  it('turns the license server off unless the environment or .env sets it', () => {
    const envFile = join(dir, '.env');
    expect(licenseServerOffByDefault(envFile, {})).toBe(true);
    writeFileSync(envFile, 'DATABASE_URL=postgres://x\nLICENSE_SERVER_ENABLED=\n');
    expect(licenseServerOffByDefault(envFile, { LICENSE_SERVER_ENABLED: ' ' })).toBe(true);
    expect(licenseServerOffByDefault(envFile, { LICENSE_SERVER_ENABLED: 'true' })).toBe(false);
    writeFileSync(envFile, 'LICENSE_SERVER_ENABLED=true\n');
    expect(licenseServerOffByDefault(envFile, {})).toBe(false);
  });

  it('gives no token when the sidecar reads one from a token file', () => {
    const envFile = join(dir, '.env');
    expect(
      ensureMatterToken(envFile, { MATTER_SIDECAR_AUTH_TOKEN_FILE: '/run/token', MATTER_SIDECAR_AUTH_TOKEN: 'x' }),
    ).toBeUndefined();
    writeFileSync(envFile, 'MATTER_SIDECAR_AUTH_TOKEN_FILE=/run/token\n');
    expect(ensureMatterToken(envFile, {})).toBeUndefined();
    expect(readFileSync(envFile, 'utf8')).toBe('MATTER_SIDECAR_AUTH_TOKEN_FILE=/run/token\n');
  });

  it('remembers choices, dropping the one-off runtime rebuild and unknown plugins, and tolerating missing or broken files', () => {
    const file = join(dir, 'choices.json');
    expect(loadChoices(file, [])).toBeUndefined();
    saveChoices(file, { ...NO_FEATURES, kiosk: true, matter: true, wagoRuntime: true, plugins: ['wago', 'gone'] });
    expect(loadChoices(file, ['wago'])).toEqual({
      ...NO_FEATURES,
      kiosk: true,
      matter: true,
      plugins: ['wago'],
    });
    writeFileSync(file, '{"plugins": "wago", "kiosk": "yes"}');
    expect(loadChoices(file, ['wago'])).toEqual(NO_FEATURES);
    writeFileSync(file, 'not json');
    expect(loadChoices(file, [])).toBeUndefined();
    expect(() => saveChoices(join(dir, 'missing/dir/choices.json'), NO_FEATURES)).not.toThrow();
  });
});
