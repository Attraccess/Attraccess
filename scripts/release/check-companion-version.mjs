#!/usr/bin/env node
/* eslint-disable no-console -- Release gate diagnostics are intentional. */
// Installed companions only update to a newer version, so every change to what ships must raise it.
import { fileURLToPath } from 'node:url';
import { checkReleaseVersion } from '../lib/release-version.mjs';

const versionFile = 'apps/companion/package.json';
const shippedRoots = ['apps/companion/', 'libs/companion-ws-client/', 'libs/ui/'];
// The app icon (electron-builder.config.cjs).
const shippedFiles = ['apps/frontend/public/icon-512.png'];
const projectConfigs = shippedRoots.map((root) => `${root}project.json`);

// Docs, tests, and configuration or tools that only check or develop the app.
const notShipped = [
  /\.md$/,
  /\.(?:spec|test)\.[cm]?[jt]sx?$/,
  /\.vectors\.json$/,
  /(?:^|\/)update-test-keys\.ts$/,
  /(?:^|\/)(?:eslint\.config\.[cm]?js|jest\.config\.ts|vitest\.config\.m?ts|tsconfig\.spec\.json)$/,
  /^apps\/companion\/tools\/(?:dev\.mjs|sign-release\.mjs|verify-macos-zips\.sh)$/,
];
const checkOnlyTarget = /^(?:serve|test|lint|typecheck|crap-score)(?:-|$)/;

export function isShippedSource(path) {
  if (shippedFiles.includes(path)) return true;
  return (
    shippedRoots.some((root) => path.startsWith(root)) &&
    !projectConfigs.includes(path) &&
    !notShipped.some((pattern) => pattern.test(path))
  );
}

/** A project.json without the targets that cannot change what ships. */
function shippedConfig(text) {
  if (text === null) return null;
  const { targets = {}, ...config } = JSON.parse(text);
  const shipped = Object.entries(targets).filter(([name]) => !checkOnlyTarget.test(name));
  return JSON.stringify({ ...config, targets: Object.fromEntries(shipped) });
}

/**
 * The resolved versions of the dependencies the packages carry, Electron and `usb`: a range in package.json can move
 * with the lockfile alone.
 */
function shippedDependencies(lockfile) {
  return [...new Set([...(lockfile ?? '').matchAll(/^ {2}'?((?:electron|usb)@[^:('\s]+)/gm)].map((match) => match[1]))]
    .sort()
    .join();
}

export function checkCompanionVersion(base = process.env.NX_AFFECTED_BASE ?? 'origin/main') {
  return checkReleaseVersion({
    base,
    versionFile,
    isSource: (path, { ancestor, show }) => {
      if (projectConfigs.includes(path)) {
        return shippedConfig(show(ancestor, path)) !== shippedConfig(show('HEAD', path));
      }
      if (path === 'pnpm-lock.yaml') {
        return shippedDependencies(show(ancestor, path)) !== shippedDependencies(show('HEAD', path));
      }
      return isShippedSource(path);
    },
    readVersion: (manifest) => JSON.parse(manifest).version,
    label: 'Companion',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(checkCompanionVersion(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
