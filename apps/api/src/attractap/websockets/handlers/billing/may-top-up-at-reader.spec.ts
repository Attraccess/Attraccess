import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../../../../settings/server-settings';
import { mayTopUpAtReader } from './may-top-up-at-reader';

describe('mayTopUpAtReader', () => {
  afterEach(() => useServerSettings(SERVER_SETTINGS_DEFAULTS));

  it.each([
    { hideBilling: false, enabled: true, expected: true },
    { hideBilling: false, enabled: false, expected: false },
    { hideBilling: true, enabled: true, expected: false },
  ])('is $expected with SumUp $enabled and billing hidden $hideBilling', async ({ hideBilling, enabled, expected }) => {
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, hideBilling });

    expect(await mayTopUpAtReader({ getIsEnabled: async () => enabled })).toBe(expected);
  });
});
