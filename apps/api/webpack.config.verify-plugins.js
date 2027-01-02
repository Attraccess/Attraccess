const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { DefinePlugin } = require('webpack');
const { join } = require('path');
const semver = require('semver');
const apiPkg = require('./package.json');

// The host under test is this checkout, which ships as the next release: a plugin that needs something added since the
// last release declares that version as its minimum, before the release has raised package.json. New features never ship in
// a patch release, so after a stable release that is the next minor version.
const currentVersion = apiPkg.version || '0.0.0';
const upcomingVersion = semver.inc(currentVersion, semver.prerelease(currentVersion) ? 'prerelease' : 'preminor');

module.exports = {
  output: {
    path: join(__dirname, '../../dist/apps/api-verify-plugins'),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.verify-packed-plugins.ts',
      tsConfig: './tsconfig.app.json',
      // `api:build` type-checks this tsconfig; a second check here only costs CPU and memory.
      typeCheckOptions: false,
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: false,
      deleteOutputPath: true,
    }),
    new DefinePlugin({
      'process.env.ATTRACCESS_VERSION': JSON.stringify(upcomingVersion),
      // Off, as in every build but `api:build:development` (see webpack.config.js): the test license key stays out.
      __ATTRACCESS_TEST_LICENSES__: 'false',
    }),
  ],
};
