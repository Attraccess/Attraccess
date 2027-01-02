const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

module.exports = {
  output: {
    path: join(__dirname, '../../dist/apps/api-asyncapi'),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.export-asyncapi.ts',
      tsConfig: './tsconfig.app.json',
      // `api:build` type-checks this tsconfig; a second check here only costs CPU and memory.
      typeCheckOptions: false,
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: true,
      deleteOutputPath: true,
    }),
  ],
};
