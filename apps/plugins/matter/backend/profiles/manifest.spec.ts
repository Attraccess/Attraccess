// The manifest is the only place a profile is declared (ATT-1548): a profile nobody has seen before gets its device
// page controls and its flow node fields from its definition alone, and a definition that names a value it does not
// have does not compile.
import {
  ARG_PREFIX,
  commandProperties,
  controlLayout,
  defineProfile,
  profileDefinition,
  shownArguments,
  toWireArguments,
  type AttributeSource,
  type ProfileDefinition,
} from '../../shared/profiles';

/** Declared only here: no renderer, schema or command code knows it. */
const SPRINKLER: ProfileDefinition = defineProfile({
  key: 'testSprinkler' as ProfileDefinition['key'],
  group: 'actuator',
  labelKey: 'profiles.valve.label',
  descriptionKey: 'profiles.valve.description',
  clusters: { required: ['valveConfigurationAndControl'], anyOf: [] },
  understoodFeatures: {},
  variants: [],
  values: [
    {
      key: 'level',
      type: 'number',
      unit: '%',
      labelKey: 'profiles.valve.values.level',
      sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'currentLevel' }],
      presence: 'required',
    },
  ],
  primaryValue: 'level',
  commands: [
    {
      kind: 'invoke',
      id: 'spray',
      name: 'Open',
      labelKey: 'profiles.valve.commands.open',
      cluster: 'valveConfigurationAndControl',
      commandId: 0,
      control: 'button',
      args: [
        {
          name: 'targetLevel',
          type: 'integer',
          required: true,
          min: 1,
          max: 100,
          labelKey: 'profiles.valve.args.targetLevel',
          control: 'slider',
          unit: '%',
          reflects: 'level',
        },
        {
          name: 'openDuration',
          type: 'duration',
          required: false,
          min: 1,
          max: 3600,
          labelKey: 'profiles.valve.args.openDuration',
          unit: 's',
        },
      ],
      effect: { value: 'level', requested: { arg: 'targetLevel' } },
    },
    {
      kind: 'invoke',
      id: 'stop',
      name: 'Close',
      labelKey: 'profiles.valve.commands.close',
      cluster: 'valveConfigurationAndControl',
      commandId: 1,
      control: 'button',
      args: [],
      effect: { value: 'level', requested: { const: 0 } },
    },
  ],
  controlGroups: [{ key: 'water', labelKey: 'profiles.valve.groups.valve', commands: ['spray', 'stop'] }],
  safetyClass: 'non_safety',
  warning: 'nonSafety',
});

describe('the profile manifest', () => {
  it('lays out the controls of an unknown profile in its groups', () => {
    expect(controlLayout(SPRINKLER).map((group) => [group.key, group.commands.map((command) => command.id)])).toEqual([
      ['water', ['spray', 'stop']],
    ]);
    expect(controlLayout(SPRINKLER, new Set(['stop']))[0].commands.map((command) => command.id)).toEqual(['stop']);
  });

  it('generates the flow node fields of an unknown profile, in both languages', () => {
    const { properties, required } = commandProperties(SPRINKLER.commands[0]);
    expect(required).toEqual([`${ARG_PREFIX}targetLevel`]);
    expect(properties[`${ARG_PREFIX}targetLevel`]).toMatchObject({
      type: 'integer',
      controlKind: 'slider',
      minimum: 1,
      maximum: 100,
      unit: '%',
      translations: { de: { title: expect.any(String) } },
    });
    expect(properties[`${ARG_PREFIX}openDuration`]).toMatchObject({ controlKind: 'duration', minimum: 1 });
    const config = { [`${ARG_PREFIX}targetLevel`]: 40, [`${ARG_PREFIX}openDuration`]: 90, device: 'x' };
    expect(toWireArguments(SPRINKLER.commands[0], shownArguments(config))).toEqual({
      targetLevel: 40,
      openDuration: 90,
    });
  });

  it('opens a valve fully unless the flow sets a level, and keeps the level on the device step', () => {
    const open = profileDefinition('valve').commands.find((command) => command.id === 'open');
    if (!open) throw new Error('valve.open is missing');
    const step = { name: 'targetLevel', available: true, min: null, max: null, step: 10, options: null };
    const { properties, required } = commandProperties(open, new Map([['targetLevel', step]]));
    expect(required).not.toContain(`${ARG_PREFIX}targetLevel`);
    expect(properties[`${ARG_PREFIX}targetLevel`]).toMatchObject({
      minimum: 10,
      maximum: 100,
      multipleOf: 10,
      default: 100,
    });
  });

  it('refuses at compile time a value key the profile does not have', () => {
    const base = {
      key: 'testWrong' as ProfileDefinition['key'],
      group: 'sensor' as const,
      labelKey: 'x',
      descriptionKey: 'x',
      clusters: { required: [], anyOf: [] },
      understoodFeatures: {},
      variants: [],
      values: [{ key: 'level', type: 'number', unit: null, labelKey: 'x', sources: [], presence: 'required' }] as const,
      commands: [],
      safetyClass: 'non_safety' as const,
    };
    // @ts-expect-error: the primary value must be one of the profile's values.
    defineProfile({ ...base, primaryValue: 'levle' });
    defineProfile({
      ...base,
      primaryValue: 'level',
      // @ts-expect-error: a control group reflects one of the profile's values.
      controlGroups: [{ key: 'g', labelKey: 'x', commands: [], reflects: 'levle' }],
    });
    // @ts-expect-error: an unknown control kind.
    defineProfile({ ...base, primaryValue: 'level', commands: [{ ...SPRINKLER.commands[1], control: 'knob' }] });
    // @ts-expect-error: an unknown cluster.
    defineProfile({ ...base, primaryValue: 'level', clusters: { required: ['doorLok'], anyOf: [] } });
    expect(true).toBe(true);
  });

  it('refuses at compile time an attribute of another cluster', () => {
    const right: AttributeSource = { cluster: 'doorLock', attribute: 'lockState' };
    // @ts-expect-error: CurrentLevel is a Level Control attribute, not a Door Lock one.
    const wrong: AttributeSource = { cluster: 'doorLock', attribute: 'currentLevel' };
    const base = {
      key: 'testSource' as ProfileDefinition['key'],
      group: 'sensor' as const,
      labelKey: 'x',
      descriptionKey: 'x',
      clusters: { required: [], anyOf: [] },
      understoodFeatures: {},
      variants: [],
      commands: [],
      primaryValue: 'state' as const,
      safetyClass: 'non_safety' as const,
    };
    const value = { key: 'state', type: 'number', unit: null, labelKey: 'x', presence: 'required' } as const;
    defineProfile({
      ...base,
      values: [{ ...value, sources: [{ cluster: 'levelControl', attribute: 'currentLevel' }] }],
    });
    defineProfile({
      ...base,
      // @ts-expect-error: a value's source pairs a cluster with one of its own attributes.
      values: [{ ...value, sources: [{ cluster: 'onOff', attribute: 'currentLevel' }] }],
    });
    expect([right, wrong].map((source) => source.cluster)).toEqual(['doorLock', 'doorLock']);
  });
});
