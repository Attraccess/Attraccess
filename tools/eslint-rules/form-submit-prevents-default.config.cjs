/**
 * Config block that enables `@nx/workspace-form-submit-prevents-default` for the given file globs.
 *
 * Tests and stories are excluded. The frontend lints from its own folder, so it adds this block with its own globs; the
 * root config covers the plugin frontends, which lint from the workspace root.
 */
module.exports = function formSubmitPreventsDefaultConfig(files) {
  return {
    files,
    ignores: ['**/*.{test,spec}.{ts,tsx}', '**/*.stories.tsx', '**/tests/**', '**/test-utils/**'],
    rules: {
      '@nx/workspace-form-submit-prevents-default': 'error',
    },
  };
};
