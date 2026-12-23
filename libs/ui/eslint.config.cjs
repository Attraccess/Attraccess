const baseConfig = require('../../eslint.config.cjs');

module.exports = [
  ...baseConfig,
  ...baseConfig.reactConfig(),
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info', 'debug', 'trace'] }],
    },
  },
  // Last: flat/react re-enables layout rules that Prettier owns.
  baseConfig.prettierConfig,
];
