const path = require('node:path');

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'org.attraccess.companion',
  productName: 'Attraccess Companion',
  icon: path.join(__dirname, '../frontend/public/icon-512.png'),
  // Electron bundles its own Node runtime; .nvmrc only selects the build toolchain.
  // Electron 45 uses Node 24 and Chromium's Brotli decoder with the CVE-2026-111497 fix.
  electronVersion: require('electron/package.json').version,
  directories: {
    output: 'dist',
  },
  // esbuild bundles everything but `usb` into out/. The package declares no dependencies, so electron-builder 26 falls
  // back to the workspace root's node_modules; keep them out of the app. afterPack adds `usb` next to app.asar.
  files: ['out/**/*', 'src/assets/**/*', 'renderer/dist/**/*', '!**/node_modules/**/*'],
  extraMetadata: {
    main: 'out/main.js',
  },
  // ponytail: the one runtime dependency, `usb`, comes with prebuilt Node-API binaries, so there is nothing to rebuild,
  // and pnpm's production-install (which trashes workspace dev-deps) is skipped
  npmRebuild: false,
  // artifactName pattern matches what copy-companion-into-assets.js and the CI expect
  artifactName: 'companion_${os}_${arch}.${ext}',
  // Built on Linux: electron-builder cannot create a DMG or sign there, so macOS ships as one ZIP per architecture.
  // identity null keeps electron-builder from signing; afterPack ad-hoc signs the .app with rcodesign instead.
  afterPack: path.join(__dirname, 'tools/after-pack.cjs'),
  mac: {
    identity: null,
    target: [{ target: 'zip', arch: ['x64', 'arm64'] }],
  },
  win: {
    icon: path.join(__dirname, 'assets/icon.ico'),
    target: [{ target: 'nsis', arch: ['x64'] }],
  },
  nsis: {
    include: path.join(__dirname, 'tools/installer.nsh'),
  },
  linux: {
    // electron-builder 26 refuses the name it derives from the scoped package name (@attraccess/companion).
    executableName: 'attraccess-companion',
    target: [{ target: 'AppImage', arch: ['x64', 'arm64'] }],
  },
};
