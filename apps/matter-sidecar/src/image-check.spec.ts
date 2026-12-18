import { COMPATIBILITY_TABLE } from '@attraccess/matter-contract';
import { IMAGE_FILES, imageProblems } from './image-check';

const entry = COMPATIBILITY_TABLE[0];
const good = { sidecarVersion: entry.sidecar, matterJs: entry.matterJs, files: [...IMAGE_FILES], env: {} };

describe('imageProblems', () => {
  it('accepts the bundle with the matter.js COMPATIBILITY_TABLE pairs it with', () => {
    expect(imageProblems(good)).toEqual([]);
    // Publishing changes only the prerelease suffix: the release line decides.
    expect(imageProblems({ ...good, sidecarVersion: `${entry.sidecar.replace(/-.*$/, '')}-nightly.12.1` })).toEqual([]);
  });

  it('fails when the installed matter.js differs from the table', () => {
    expect(imageProblems({ ...good, matterJs: '0.17.9' })).toEqual([
      `matter.js 0.17.9 is installed, but COMPATIBILITY_TABLE pairs this sidecar with ${entry.matterJs}`,
    ]);
  });

  it('fails for a sidecar release the table does not list', () => {
    expect(imageProblems({ ...good, sidecarVersion: '9.9.9' })).toEqual([
      'sidecar 9.9.9 is not listed in COMPATIBILITY_TABLE',
    ]);
  });

  it('fails when anything beyond the bundle and its install is shipped', () => {
    expect(imageProblems({ ...good, files: [...IMAGE_FILES, 'src', 'main.js.map'] })).toEqual([
      'unexpected files in the image: main.js.map, src',
    ]);
  });

  it('fails when a token is baked into the environment, and ignores empty ones', () => {
    expect(
      imageProblems({
        ...good,
        env: { MATTER_SIDECAR_AUTH_TOKEN: 'x', MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS: '', MATTER_SIDECAR_PORT: '8581' },
      }),
    ).toEqual(['the image sets MATTER_SIDECAR_AUTH_TOKEN; a token must never be baked in']);
  });
});
