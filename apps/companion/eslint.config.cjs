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
  // Icon-only controls need a translated accessible name. This project lints from its
  // own folder, where the root config's workspace-relative globs never match.
  baseConfig.iconButtonHasLabelConfig(['renderer/**/*.tsx']),
  // Last: flat/react re-enables layout rules that Prettier owns.
  baseConfig.prettierConfig,
];
