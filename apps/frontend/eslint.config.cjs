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
    // Vendored, Emscripten-generated output (see tools/vendor-openscad.mjs).
    // Downloaded verbatim and not authored here, so it is neither linted nor
    // typechecked. Ignoring the directory rather than one filename, since the
    // build's output filenames are upstream's to choose.
    ignores: ['public/openscad/**'],
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    ignores: ['**/*.json'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info', 'debug', 'trace'] }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='fetch']",
          message:
            'Use a generated React Query hook instead of fetch(). If a direct request is necessary, disable this rule for that statement and explain why.',
        },
        {
          selector: "CallExpression[callee.property.name='fetch']",
          message:
            'Use a generated React Query hook instead of fetch(). If a direct request is necessary, disable this rule for that statement and explain why.',
        },
        {
          // ATT-1440: users without resources.read get a 403, and repeating it on mount looped the resource page.
          selector: "ImportSpecifier[imported.name='useResourceIntroducersGetNames']",
          message: 'Use useResourceIntroducerNames: it checks the permission and does not repeat a refused request.',
        },
      ],
      ...reactCompilerRulesAsWarn,
    },
  },
  {
    // Web worker entry points run outside a window: `self` is the legitimate global
    // (there is no `window`), not the confusing-browser-global that this rule guards
    // against in ordinary app code.
    files: ['**/*.worker.ts'],
    rules: {
      'no-restricted-globals': 'off',
    },
  },
  // ATT-1224: this project lints from its own folder, where the root config's workspace-relative globs never match.
  baseConfig.noHookReturnTypeConfig(['src/**/*.{ts,tsx}']),
  // Icon-only controls need a translated accessible name.
  baseConfig.iconButtonHasLabelConfig(['src/**/*.tsx']),
  // Last: flat/react re-enables layout rules that Prettier owns.
  baseConfig.prettierConfig,
];
