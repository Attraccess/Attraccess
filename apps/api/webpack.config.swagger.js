const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { DefinePlugin } = require('webpack');
const { join } = require('path');
const apiPkg = require('./package.json');

module.exports = {
  output: {
    path: join(__dirname, '../../dist/apps/api-swagger'),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.export-swagger.ts',
      tsConfig: './tsconfig.app.json',
      // `api:build` type-checks this tsconfig; a second check here only costs CPU and memory.
      typeCheckOptions: false,
      assets: ['./src/assets'],
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: true,
      deleteOutputPath: true,
    }),
    new DefinePlugin({
      'process.env.ATTRACCESS_VERSION': JSON.stringify(apiPkg.version || '0.0.0'),
      // Off, as in every build but `api:build:development` (see webpack.config.js): the test license key stays out.
      __ATTRACCESS_TEST_LICENSES__: 'false',
    }),
  ],
};
