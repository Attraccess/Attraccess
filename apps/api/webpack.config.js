const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { DefinePlugin, IgnorePlugin } = require('webpack');
const { join } = require('path');
const apiPkg = require('./package.json');

/**
 * `env.testLicenses` comes only from `--env=testLicenses`, which only the `development` configuration of `api:build`
 * passes (apps/api/project.json). It turns on the build-time gate in src/license/test-licenses.gate.ts: development
 * builds then also accept license keys signed with the public TEST key. Every other build defines the gate as `false`,
 * so webpack drops the gated code and the test key never reaches the bundle (scripts/checks/verify-server-image.mjs
 * checks the image). Never derive it from NODE_ENV or anything else that is set at runtime.
 */
module.exports = (env = {}) => {
  const testLicenses = env.testLicenses === true;
  return {
    output: {
      path: join(__dirname, '../../dist/apps/api'),
      // The development and production builds share this folder. Without cleaning it, a production build after
      // `pnpm serve` keeps the development build's main.js.map, which holds the TEST key (NxAppWebpackPlugin's
      // `deleteOutputPath` no longer does anything). api:export-asyncapi writes asyncapi.json into this folder, so it stays.
      clean: { keep: /^asyncapi\.json$/ },
    },
    plugins: [
      new NxAppWebpackPlugin({
        target: 'node',
        compiler: 'tsc',
        main: './src/main.ts',
        tsConfig: './tsconfig.app.json',
        // `pnpm serve` runs this build again on every change. Checking the whole API each time slows the restart and
        // adds a process; editors, the pre-commit hook and the production build report type errors.
        typeCheckOptions: testLicenses ? false : undefined,
        assets: ['./src/assets'],
        optimization: false,
        outputHashing: 'none',
        generatePackageJson: true,
        // Loaded only by the model's thread (src/attractap/reader-images/focus-worker.ts), which the bundle starts from
        // a string: no import shows it to the generated package.json.
        runtimeDependencies: ['onnxruntime-node'],
      }),
      new DefinePlugin({
        'process.env.ATTRACCESS_VERSION': JSON.stringify(apiPkg.version || '0.0.0'),
        __ATTRACCESS_TEST_LICENSES__: JSON.stringify(testLicenses),
      }),
      // A second guard: webpack already drops the gated branch that requires the TEST key; without the gate the
      // module cannot be built even if a later change made the condition something webpack cannot evaluate (the
      // require then throws, so the build still accepts no TEST key).
      ...(testLicenses ? [] : [new IgnorePlugin({ resourceRegExp: /test-only-worthless-license-public-key$/ })]),
    ],
  };
};
