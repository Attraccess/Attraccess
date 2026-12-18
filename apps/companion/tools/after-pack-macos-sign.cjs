// electron-builder afterPack hook: ad-hoc signs the macOS .app before it is zipped.
//
// electron-builder cannot sign macOS apps off macOS, and with `mac.identity: null` it never tries to. Rewriting
// Info.plist and the app bundle invalidates Electron's own signature, and an unsigned arm64 app is killed at launch on
// Apple Silicon. `rcodesign sign <App>.app` signs the main executable, the nested frameworks and the helpers (bundles
// are signed recursively by default) with an ad-hoc signature. No Apple account is needed.
//
// Later, with an Apple Developer ID: sign with `rcodesign sign --p12-file <cert.p12> --p12-password-file <file>
// --code-signature-flags runtime --entitlements-xml-file <plist> <App>.app`, then notarize the finished ZIP/app with
// `rcodesign notary-submit --api-key-file <App Store Connect key.json> --staple <file>`. Both run on Linux, so no
// macOS runner is needed.
const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');

function hasCommand(command) {
  return spawnSync(command, ['--help'], { stdio: 'ignore' }).error === undefined;
}

module.exports = async function afterPackMacosSign(context) {
  if (context.electronPlatformName !== 'darwin') return;

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);

  if (hasCommand('rcodesign')) {
    console.log(`[after-pack] ad-hoc signing ${appPath} with rcodesign`);
    execFileSync('rcodesign', ['sign', appPath], { stdio: 'inherit' });
    return;
  }
  if (process.platform === 'darwin') {
    console.log(`[after-pack] rcodesign not found, ad-hoc signing ${appPath} with codesign`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
    return;
  }
  throw new Error(
    'rcodesign is required to ad-hoc sign the macOS app on this host, and it is not on PATH. ' +
      'Run the build inside `nix shell nixpkgs#rcodesign`, or install it as the CI step "Install rcodesign" in ' +
      '.github/workflows/build-companion-binaries.yml does. Refusing to produce an unsigned macOS ZIP.',
  );
};
