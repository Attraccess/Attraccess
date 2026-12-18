import { manifest } from '../../runtime-artifact-fixtures.test-utils';
import { validateRuntimeManifest } from './verification';

const legacyHardware = {
  platform: manifest.hardware.platform,
  firmwareBaseline: manifest.hardware.firmwareBaseline,
  profile: manifest.hardware.profile,
};
const withHardware = (hardware: Record<string, unknown>) => ({ ...manifest, hardware });

describe('validateRuntimeManifest hardware models', () => {
  it('reads a pre-variant manifest with model 751-9301 as supporting only the 751-9301', () => {
    expect(validateRuntimeManifest(withHardware({ ...legacyHardware, model: '751-9301' })).hardware.models).toEqual([
      '751-9301',
    ]);
  });

  it.each(['751-9401', '751-9402', '751-9403', 'other'])('rejects a legacy single model %s', (model) => {
    expect(() => validateRuntimeManifest(withHardware({ ...legacyHardware, model }))).toThrow(
      'Invalid runtime artifact',
    );
  });

  it('accepts every supported variant in a models list, in the declared order', () => {
    expect(
      validateRuntimeManifest(withHardware({ ...legacyHardware, models: ['751-9403', '751-9301', '751-9401'] }))
        .hardware.models,
    ).toEqual(['751-9403', '751-9301', '751-9401']);
  });

  it.each([
    ['the out-of-scope 751-9412', ['751-9301', '751-9412']],
    ['an unknown model', ['751-9301', '751-9999']],
    ['an empty list', []],
    ['a duplicated model', ['751-9301', '751-9301']],
    ['a non-string entry', ['751-9301', 9301]],
    ['a string instead of a list', '751-9301'],
  ])('rejects a models list with %s', (_scenario, models) => {
    expect(() => validateRuntimeManifest(withHardware({ ...legacyHardware, models }))).toThrow(
      'Invalid runtime artifact',
    );
  });

  it('rejects a manifest that declares both model and models', () => {
    expect(() =>
      validateRuntimeManifest(withHardware({ ...legacyHardware, model: '751-9301', models: ['751-9301'] })),
    ).toThrow('Invalid runtime artifact');
  });

  it('rejects a manifest that declares neither model nor models', () => {
    expect(() => validateRuntimeManifest(withHardware(legacyHardware))).toThrow('Invalid runtime artifact');
  });
});
