import type { WagoDiagnostics } from '../../diagnostics-types';
import { controllerAttention } from './attention';

type Diagnostics = Parameters<typeof controllerAttention>[0];
type Reference = WagoDiagnostics['references'][number];

const diagnostics = (changes: object = {}) =>
  ({
    controllerId: 3,
    incompatible: false,
    configuration: { appliedRevision: 1, rejected: false },
    faults: [],
    references: [],
    ...changes,
  }) as unknown as Diagnostics;
const reference = (changes: Partial<Reference>) =>
  ({ channelId: 'lamp', resourceId: 1, flowId: 2, flowName: 'Open', ...changes }) as Reference;
const parts = [{ key: 'lamp', name: { en: 'Lamp', de: 'Lampe' }, states: [], events: [], actions: [] }];
const items = (changes: object) => controllerAttention(diagnostics(changes), parts);

describe('what needs attention on a controller', () => {
  it('is nothing while everything fits', () => {
    expect(items({})).toEqual([]);
  });

  it('is its runtime and its configuration, with a link to where it is changed', () => {
    const found = items({ incompatible: true, configuration: { appliedRevision: null, rejected: true } });
    expect(found.map(({ key, severity }) => [key, severity])).toEqual([
      ['incompatible', 'danger'],
      ['configuration-rejected', 'warning'],
      ['configuration-missing', 'info'],
    ]);
    expect(found.map(({ link }) => link)).toEqual([
      '/devices/wago/3/settings',
      '/devices/wago/3/configuration',
      '/devices/wago/3/configuration',
    ]);
    for (const { text } of found) expect(text.de).not.toBe(text.en);
  });

  it('is a fault of a channel, in words where the code is known', () => {
    const [known, unknown] = items({
      faults: [
        { channelId: 'lamp', code: 'device_write_failed' },
        { channelId: 'gone', code: 'something_new' },
      ],
    });
    expect(known).toMatchObject({
      key: 'fault:lamp',
      text: {
        en: 'Fault on "Lamp": the output could not be written.',
        de: 'Störung an „Lampe“: der Ausgang konnte nicht geschrieben werden.',
      },
    });
    expect(unknown.text.en).toBe('Fault on "gone": something_new.');
  });

  it('is a flow that uses a channel in a way that no longer works, or no channel at all', () => {
    const [lamp, none] = items({
      references: [
        reference({ invalid: true }),
        reference({ invalid: true }),
        reference({ invalid: true, channelId: '', flowName: null, flowId: 9 }),
      ],
    });
    expect(lamp).toMatchObject({ key: 'flow:lamp', severity: 'warning' });
    expect(lamp.text.en).toContain('"Lamp"');
    expect(lamp.text.en).toContain(': "Open".');
    expect(none.text.en).toBe('Flows use this controller without a selected channel: #9.');
  });

  it('is an output that several flows control, with a few of them by name', () => {
    const references = Array.from({ length: 7 }, (_, flowId) =>
      reference({ conflict: true, flowId, flowName: `Flow ${flowId}` }),
    );
    const [shared] = items({
      references: [...references, reference({ conflict: true, flowId: null, flowName: null })],
    });
    expect(shared).toMatchObject({ key: 'shared:lamp', severity: 'info' });
    expect(shared.text.en).toContain('"Flow 4", …');
    expect(shared.text.de).toContain('„Lampe“');
  });
});
