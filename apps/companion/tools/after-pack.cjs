// electron-builder afterPack hook, run for every target: adds usb, then signs a macOS app, which seals what is in it.
const { copyUsbRuntime, verifyUsbRuntime } = require('./usb-runtime.cjs');
const signMacos = require('./after-pack-macos-sign.cjs');

// electron-builder's Arch enum.
const ARCH = { 1: 'x64', 3: 'arm64' };

module.exports = async function afterPack(context) {
  const resources = context.packager.getResourcesDir(context.appOutDir);
  const arch = ARCH[context.arch] ?? String(context.arch);
  copyUsbRuntime(resources, context.electronPlatformName, arch);
  verifyUsbRuntime(resources, context.electronPlatformName, arch);
  await signMacos(context);
};
