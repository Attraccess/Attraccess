// The settings of the event, state changed, read, wait and health nodes: what each offers for a device, in both
// languages, and what saving refuses.
import { LOCK_EVENT_DEFINITIONS, PROFILE_CATALOGUE, profileLabel } from '../../shared/profiles';
import { bridge, doorLock, meterPlug } from '../testing/flow-devices.test-utils';
import { createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { valueRef, valuesOf } from './offers';
import type { MatterNodeKind } from './state-schema.service';

type Option = { const: unknown; title: string; translations?: { de: { title: string } } };
type Field = { title?: string; oneOf?: Option[]; items?: { oneOf: Option[] }; [key: string]: unknown };
type Row = { label: string; value: string; translations: { de: { label: string; value: string } } };
type Schema = { properties: Record<string, Field>; required: string[]; preview: Row[] };

const POWER = { nodeId: '12', endpointId: 1, value: 'electricalPower.activePower' };
const LOCK = { nodeId: '30', endpointId: 1 };
const KINDS: MatterNodeKind[] = ['event', 'changed', 'read', 'wait', 'health'];
const consts = (field: Field | undefined) => (field?.oneOf ?? field?.items?.oneOf ?? []).map((option) => option.const);

describe('settings of the Matter state and event nodes', () => {
  let h: MatterHarness;
  const schema = async (kind: MatterNodeKind, config: Record<string, unknown> = {}, purpose = 'editor') =>
    (await h.schemas.schema(kind, config, purpose as never)) as unknown as Schema;
  const fieldsOf = async (kind: MatterNodeKind, config: Record<string, unknown>) =>
    Object.keys((await schema(kind, config)).properties);
  const errorsOf = async (kind: MatterNodeKind, config: Record<string, unknown>) =>
    (await h.schemas.validate(kind, config)).map(({ field }) => field);

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [meterPlug(), bridge(), doorLock()];
  });
  afterEach(() => h.close());

  it('asks for the device first, then narrows every next choice', async () => {
    expect(consts((await schema('read')).properties.nodeId)).toEqual(['12', '20', '30']);
    expect(await fieldsOf('read', {})).toEqual(['nodeId', 'failureBehavior']);
    const parts = await schema('read', { nodeId: '20' });
    expect(Object.keys(parts.properties)).toEqual(['nodeId', 'endpointId', 'failureBehavior']);
    expect(parts.properties.endpointId.oneOf?.map(({ title }) => title)).toEqual([
      'Whole device (0)',
      'Window (3)',
      expect.stringMatching(/\(4\)$/),
    ]);
    expect(await fieldsOf('read', POWER)).toEqual(['nodeId', 'endpointId', 'value', 'readFrom', 'failureBehavior']);
  });

  it('preselects the only part with values of its own and shows its values at once', async () => {
    const { properties } = await schema('changed', { nodeId: '12' });
    expect(properties.endpointId.default).toBe(1);
    expect(consts(properties.value)).toEqual(
      expect.arrayContaining(['onOff.on', 'electricalPower.activePower', 'electricalEnergy.importedCumulative']),
    );
    const energy = properties.value.oneOf?.find((option) => option.const === 'electricalEnergy.importedCumulative');
    expect(energy?.title).toMatch(/: .*kWh/);
  });

  it('offers reachability of a bridged part, and health values in read state only', async () => {
    const bridged = { nodeId: '20', endpointId: 4 };
    for (const kind of ['changed', 'read', 'wait'] as const) {
      const values = consts((await schema(kind, bridged)).properties.value) as string[];
      expect(values).toContain('reachability.reachable');
      expect(values.some((value) => value.startsWith('health.'))).toBe(kind === 'read');
    }
  });

  it('never offers the constraint of a value', async () => {
    const constraints = PROFILE_CATALOGUE.flatMap((profile) =>
      profile.values.filter((value) => value.role === 'constraint').map((value) => valueRef({ profile, value })),
    );
    expect(constraints.length).toBeGreaterThan(0);
    for (const value of constraints) {
      expect(await errorsOf('read', { ...POWER, value })).toEqual(['value']);
    }
    // A temperature sensor has some: the range it can measure.
    h.fake.nodes = [node('12', { endpoints: [endpoint(0, [0x28]), endpoint(1, [0x0402])] })];
    const matched = valuesOf(h.fake.nodes[0].endpoints[1], 'read').map(({ ref }) => ref);
    const all = matchProfiles(matchInputOf(h.fake.nodes[0].endpoints[1])).flatMap((match) =>
      match.values.map(({ definition }) => valueRef({ profile: match.definition, value: definition })),
    );
    expect(all.some((value) => constraints.includes(value))).toBe(true);
    expect(matched.filter((value) => constraints.includes(value))).toEqual([]);
  });

  it('asks for what a start needs, by the type of the value', async () => {
    const own = async (config: Record<string, unknown>) => (await fieldsOf('changed', config)).slice(3);
    const onOff = { ...POWER, value: 'onOff.on' };
    expect(await own(POWER)).toEqual(['startWhen', 'minimumChange', 'checkCurrent']);
    expect(await own({ ...POWER, startWhen: 'above' })).toEqual(['startWhen', 'limit', 'hysteresis', 'checkCurrent']);
    expect(await own(onOff)).toEqual(['startWhen', 'checkCurrent']);
    expect(await own({ ...onOff, startWhen: 'becomes' })).toEqual(['startWhen', 'equals', 'checkCurrent']);
    const { properties, required } = await schema('changed', { ...POWER, startWhen: 'below' });
    expect(consts(properties.startWhen)).toEqual(['any', 'above', 'below']);
    expect(properties.limit.unit).toBe('W');
    expect(required).toEqual(['nodeId', 'endpointId', 'value', 'startWhen', 'limit']);
    const becomes = await schema('changed', { ...onOff, startWhen: 'becomes' });
    expect(consts(becomes.properties.startWhen)).toEqual(['any', 'becomes']);
    expect(consts(becomes.properties.equals)).toEqual(['true', 'false']);
  });

  it('asks a wait for a condition and a time', async () => {
    const number = await schema('wait', POWER);
    expect(consts(number.properties.condition)).toEqual(['above', 'below', 'equals']);
    expect(number.properties.timeout).toMatchObject({
      controlKind: 'duration',
      default: 30,
      minimum: 1,
      maximum: 86_400,
    });
    const lock = await schema('wait', { ...LOCK, value: 'doorLock.lockState' });
    expect(consts(lock.properties.condition)).toEqual(['equals']);
    expect(consts(lock.properties.equals)).toContain('locked');
  });

  it('hides where to read from for a computed value', async () => {
    expect(await fieldsOf('read', { ...LOCK, value: 'doorLock.condition' })).not.toContain('readFrom');
  });

  it('offers door lock events only, with the filter of each', async () => {
    const { properties } = await schema('event', { ...LOCK, event: 'doorLock.alarm' });
    expect(consts(properties.endpointId)).toEqual([1]);
    expect(consts(properties.event)).toEqual([
      'doorLock.alarm',
      'doorLock.doorStateChange',
      'doorLock.lockOperation',
      'doorLock.lockOperationError',
      'doorLock.lockUserChange',
    ]);
    expect(consts(properties.only)).toEqual(expect.arrayContaining(['any', 'lockJammed']));
    expect(await fieldsOf('event', { ...LOCK, event: 'doorLock.lockUserChange' })).not.toContain('only');
    // A device without any says so itself: there is no part to choose, also not one left over from another device.
    const none = (await schema('event', { nodeId: '12', endpointId: 1 })).properties;
    expect(Object.keys(none)).toEqual(['nodeId']);
    expect(none.nodeId.description).toContain('no events');
  });

  it('asks a health node for a device and its states only', async () => {
    expect(await fieldsOf('health', { nodeId: '12' })).toEqual(['nodeId', 'startWhen']);
    const { properties } = await schema('health', { nodeId: '12', startWhen: 'becomes' });
    expect(consts(properties.states)).toEqual(['reachable', 'sleeping', 'stale', 'unreachable', 'faulted']);
  });

  it('says everything in both languages, without a safety notice or a protocol ID', async () => {
    const configs = [
      {},
      { ...POWER, startWhen: 'above' },
      { ...POWER, value: 'onOff.on', startWhen: 'becomes' },
      { ...LOCK, value: 'doorLock.lockState', startWhen: 'becomes', event: 'doorLock.lockOperation' },
      { nodeId: '20', endpointId: 3, value: 'contact.closed' },
    ];
    const texts = (value: unknown): Record<string, unknown>[] => {
      if (Array.isArray(value)) return value.flatMap(texts);
      if (typeof value !== 'object' || value === null) return [];
      const own = value as Record<string, unknown>;
      return [
        ...('title' in own && !('de' in own) ? [own] : []),
        ...Object.entries(own).flatMap(([key, inner]) => (key === 'translations' ? [] : texts(inner))),
      ];
    };
    for (const kind of KINDS) {
      for (const config of configs) {
        const result = await schema(kind, config);
        expect(JSON.stringify(result)).not.toMatch(/warning|cluster|attribute/i);
        expect(result.preview.length).toBeLessThanOrEqual(4);
        for (const row of result.preview)
          expect(row.translations.de).toEqual({ label: expect.any(String), value: expect.any(String) });
        // A device has the name its owner gave it, in every language.
        const { nodeId, ...fields } = result.properties;
        for (const text of [...texts(fields), { ...nodeId, oneOf: [] } as Record<string, unknown>]) {
          const de = (text.translations as { de?: { title?: string; description?: string } } | undefined)?.de;
          expect([text.title, de?.title]).toEqual([text.title, expect.any(String)]);
          if (text.description) expect(de?.description).toBeTruthy();
        }
      }
    }
  });

  // `localized` falls back to English and then to the key, so a missing text is only seen in the catalogue itself.
  it('has every text of a value, a choice and an event in both languages', () => {
    const keys = [
      ...PROFILE_CATALOGUE.flatMap((profile) => [
        profile.labelKey,
        ...profile.values.flatMap((value) => [
          value.labelKey,
          ...(value.type === 'enum' ? (value.constraints?.enum ?? []).filter(Boolean) : []).map((choice) => {
            const own = `profiles.${profile.key}.enum.${choice}`;
            return profileLabel(own) === undefined ? `profiles.enum.${choice}` : own;
          }),
        ]),
      ]),
      'profiles.booleans.yes',
      'profiles.booleans.no',
      ...LOCK_EVENT_DEFINITIONS.flatMap(({ labelKey, filter }) => [
        labelKey,
        ...(filter ? [filter.titleKey, ...filter.options.map(filter.optionKey)] : []),
      ]),
    ];
    const missing = keys.flatMap((key) =>
      (['en', 'de'] as const).filter((lang) => !profileLabel(key, lang)).map((lang) => `${key} (${lang})`),
    );
    expect(missing).toEqual([]);
  });

  it('asks for the settings again after every choice that decides about the next', async () => {
    const decisive = async (kind: MatterNodeKind, config: Record<string, unknown>) =>
      Object.entries((await schema(kind, config)).properties)
        .filter(([, field]) => field.refreshesSchema === true)
        .map(([name]) => name);
    expect(await decisive('changed', POWER)).toEqual(['nodeId', 'endpointId', 'value', 'startWhen']);
    expect(await decisive('event', LOCK)).toEqual(['nodeId', 'endpointId', 'event']);
    expect(await decisive('health', { nodeId: '12' })).toEqual(['nodeId', 'startWhen']);
  });

  // A number stays on one line with its unit: the canvas rows are narrow.
  it('shows what was chosen on the canvas, also while only the chosen device is asked for', async () => {
    const rows = async (kind: MatterNodeKind, config: Record<string, unknown>) =>
      (await schema(kind, config, 'preview')).preview.map(({ value, translations }) => [value, translations.de.value]);
    expect((await rows('changed', { ...POWER, startWhen: 'above', limit: 1500.5 })).slice(3)).toEqual([
      ['Rises above 1,500.5\u00a0W', 'Steigt über 1.500,5\u00a0W'],
    ]);
    expect((await rows('wait', { ...POWER, value: 'onOff.on', equals: 'true', timeout: 120 }))[3][0]).toMatch(
      /^Equals .*, up to 2\u00a0min$/,
    );
    expect((await rows('read', POWER))[3]).toEqual(['Device, now', 'Gerät, jetzt']);
    expect(await rows('health', { nodeId: '12' })).toEqual([
      ['Plug workshop', 'Plug workshop'],
      ['Any change', 'Jede Änderung'],
    ]);
    expect(h.fake.sent('inventory.list')).toEqual([]);
  });

  describe('validation', () => {
    it('names every missing or invalid setting', async () => {
      expect(await errorsOf('changed', {})).toEqual(['nodeId', 'endpointId', 'value']);
      expect(await errorsOf('event', LOCK)).toEqual(['event']);
      expect(await errorsOf('event', { ...LOCK, event: 'doorLock.alarm', only: 'nonsense' })).toEqual(['only']);
      expect(await errorsOf('health', { nodeId: '12', startWhen: 'becomes', states: [] })).toEqual(['states']);
      expect(await errorsOf('health', { nodeId: '12', startWhen: 'becomes', states: ['unknown'] })).toEqual(['states']);
      expect(await errorsOf('changed', { ...POWER, startWhen: 'above' })).toEqual(['limit']);
      expect(await errorsOf('changed', { ...POWER, startWhen: 'above', limit: 1, hysteresis: -1 })).toEqual([
        'hysteresis',
      ]);
      expect(await errorsOf('changed', { ...POWER, minimumChange: -1 })).toEqual(['minimumChange']);
      expect(await errorsOf('changed', { ...POWER, startWhen: 'becomes' })).toEqual(['startWhen']);
      expect(await errorsOf('changed', { ...POWER, value: 'onOff.on', startWhen: 'becomes', equals: 'maybe' })).toEqual(
        ['equals'],
      );
      expect(await errorsOf('read', { ...POWER, readFrom: 'cache', failureBehavior: 'x' })).toEqual([
        'readFrom',
        'failureBehavior',
      ]);
      for (const timeout of [0, 86_401, 'soon']) {
        expect(await errorsOf('wait', { ...POWER, condition: 'above', limit: 1, timeout })).toEqual(['timeout']);
      }
    });

    it('accepts complete settings of every node', async () => {
      expect(await errorsOf('changed', { ...POWER, startWhen: 'above', limit: 0 })).toEqual([]);
      expect(await errorsOf('read', POWER)).toEqual([]);
      expect(await errorsOf('wait', { ...POWER, condition: 'equals', limit: 0 })).toEqual([]);
      expect(await errorsOf('event', { ...LOCK, event: 'doorLock.alarm', only: 'lockJammed' })).toEqual([]);
      expect(await errorsOf('health', { nodeId: '12', startWhen: 'becomes', states: ['stale'] })).toEqual([]);
    });

    it('refuses a device, part or value that is gone, on its own field', async () => {
      expect(await errorsOf('read', { ...POWER, nodeId: '99' })).toEqual(['nodeId']);
      expect(await errorsOf('read', { ...POWER, nodeId: 'abc' })).toEqual(['nodeId']);
      expect(await errorsOf('health', { nodeId: '99' })).toEqual(['nodeId']);
      expect(await errorsOf('read', { ...POWER, endpointId: 7 })).toEqual(['endpointId']);
      expect(await errorsOf('event', { nodeId: '12', endpointId: 1, event: 'doorLock.alarm' })).toEqual(['endpointId']);
      h.fake.nodes = [node('12', { endpoints: [endpoint(0, [0x28]), endpoint(1, [6])] })];
      expect(await errorsOf('read', POWER)).toEqual(['value']);
    });

    it('lets the saved choice stand while the sidecar cannot be asked', async () => {
      h.fake.setState('degraded');
      for (const kind of ['changed', 'read'] as const) expect(await errorsOf(kind, POWER)).toEqual([]);
      const { properties, preview } = await schema('read', POWER);
      expect(properties.nodeId.description).toContain('not reachable');
      expect(preview.map(({ value }) => value).slice(0, 2)).toEqual(['12', '1']);
    });
  });
});
