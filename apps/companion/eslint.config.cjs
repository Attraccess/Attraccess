const nx = require('@nx/eslint-plugin');
const { fixupConfigRules } = require('@eslint/compat');
const baseConfig = require('../../eslint.config.cjs');

module.exports = [
  ...baseConfig,
  // eslint-plugin-react, jsx-a11y and import still call context methods ESLint 10 removed.
  ...fixupConfigRules(nx.configs['flat/react']),
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info', 'debug', 'trace'] }],
    },
  },
  // Repo care 2026-12-19, Area 12: icon-only controls need a translated accessible name. This project lints from its
  // own folder, where the root config's workspace-relative globs never match.
  baseConfig.iconButtonHasLabelConfig(['renderer/**/*.tsx']),
  // Last: flat/react re-enables layout rules that Prettier owns.
  baseConfig.prettierConfig,
];
