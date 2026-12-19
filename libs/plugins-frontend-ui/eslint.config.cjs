const nx = require('@nx/eslint-plugin');
const { fixupConfigRules } = require('@eslint/compat');
const baseConfig = require('../../eslint.config.cjs');

const reactCompilerRulesAsWarn = {
  'react-hooks/set-state-in-effect': 'off',
  'react-hooks/refs': 'off',
  'react-hooks/immutability': 'off',
  'react-hooks/purity': 'off',
  'react-hooks/preserve-manual-memoization': 'off',
  'react-hooks/static-components': 'off',
  'react-hooks/use-memo': 'off',
  'react-hooks/incompatible-library': 'off',
  'react-hooks/globals': 'off',
  'react-hooks/error-boundaries': 'off',
  'react-hooks/set-state-in-render': 'off',
  'react-hooks/unsupported-syntax': 'off',
  'react-hooks/config': 'off',
  'react-hooks/gating': 'off',
};

module.exports = [
  ...baseConfig,
  // eslint-plugin-react, jsx-a11y and import still call context methods ESLint 10 removed.
  ...fixupConfigRules(nx.configs['flat/react']),
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info', 'debug', 'trace'] }],
      ...reactCompilerRulesAsWarn,
    },
  },
  // ATT-1224: this project lints from its own folder, where the root config's workspace-relative globs never match.
  baseConfig.noHookReturnTypeConfig(['src/**/*.{ts,tsx}']),
  // Repo care 2026-12-19, Area 12: icon-only controls need a translated accessible name.
  baseConfig.iconButtonHasLabelConfig(['src/**/*.tsx']),
  // Last: flat/react re-enables layout rules that Prettier owns.
  baseConfig.prettierConfig,
];
