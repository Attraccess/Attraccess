/**
 * Config block that enables `@nx/workspace-icon-button-has-label` (Repo care 2026-12-19, Area 12) for the given file
 * globs.
 *
 * Icon-only controls need a translated accessible name. Tests and stories are excluded. Projects whose lint target
 * runs ESLint from their own folder (frontend, plugins-frontend-ui, plugins-frontend-sdk, companion) match globs
 * relative to that folder, so they add this block with their own globs; the root config covers the plugin frontends,
 * which lint from the workspace root.
 */
module.exports = function iconButtonHasLabelConfig(files) {
  return {
    files,
    ignores: ['**/*.{test,spec}.{ts,tsx}', '**/*.stories.tsx', '**/tests/**', '**/test-utils/**'],
    rules: {
      '@nx/workspace-icon-button-has-label': 'error',
    },
  };
};
