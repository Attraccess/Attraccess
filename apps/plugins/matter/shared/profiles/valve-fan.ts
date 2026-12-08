// Valves (Valve Configuration and Control) and fans (Fan Control). A valve opens for an optional duration and, with
// the `level` feature, to an optional level; a fault stands out. A fan's mode and speed are attribute writes: the
// modes offered follow the device's FanModeSequence.
import { COMMAND, DEVICE_TYPE } from './clusters';
import { defineProfile } from './types';

const v = 'profiles.valve';
const f = 'profiles.fan';

/** Valve Configuration and Control ValveStateEnum, by wire value. */
export const VALVE_STATES = ['closed', 'open', 'transitioning'] as const;
/** Fan Control FanModeEnum, by wire value. */
export const FAN_MODES = ['off', 'low', 'medium', 'high', 'on', 'auto', 'smart'] as const;

export const VALVE_PROFILE = defineProfile({
  key: 'valve',
  group: 'actuator',
  labelKey: `${v}.label`,
  descriptionKey: `${v}.description`,
  clusters: { required: ['valveConfigurationAndControl'], anyOf: [] },
  understoodFeatures: { valveConfigurationAndControl: ['level'] },
  variants: [{ key: 'waterValve', labelKey: `${v}.variants.waterValve`, deviceTypes: [DEVICE_TYPE.waterValve] }],
  values: [
    {
      key: 'state',
      type: 'enum',
      unit: null,
      labelKey: `${v}.values.state`,
      sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'currentState' }],
      presence: 'required',
      constraints: { enum: VALVE_STATES },
    },
    {
      key: 'level',
      type: 'number',
      unit: '%',
      labelKey: `${v}.values.level`,
      sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'currentLevel' }],
      presence: 'expected',
      requiresFeatures: ['level'],
      constraints: { min: 0, max: 100, step: 1 },
    },
    {
      key: 'remainingDuration',
      type: 'number',
      unit: 's',
      labelKey: `${v}.values.remainingDuration`,
      sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'remainingDuration' }],
      presence: 'optional',
    },
    {
      key: 'fault',
      type: 'boolean',
      unit: null,
      labelKey: `${v}.values.fault`,
      sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'valveFault' }],
      presence: 'optional',
      converter: 'anyFlag',
      alarm: [true],
    },
    {
      key: 'levelStep',
      type: 'number',
      unit: '%',
      labelKey: `${v}.values.levelStep`,
      sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'levelStep' }],
      presence: 'optional',
      requiresFeatures: ['level'],
      role: 'constraint',
    },
  ],
  primaryValue: 'state',
  commands: [
    {
      kind: 'invoke',
      id: 'open',
      name: 'Open',
      labelKey: `${v}.commands.open`,
      cluster: 'valveConfigurationAndControl',
      commandId: COMMAND.valveConfigurationAndControl.open,
      control: 'button',
      args: [
        {
          name: 'openDuration',
          type: 'duration',
          required: false,
          min: 1,
          max: 0xfffffffe,
          labelKey: `${v}.args.openDuration`,
          control: 'duration',
          unit: 's',
        },
        {
          name: 'targetLevel',
          type: 'integer',
          required: false,
          min: 1,
          max: 100,
          step: 1,
          // A flow that leaves the level alone opens fully, as an open without a level does.
          default: 100,
          labelKey: `${v}.args.targetLevel`,
          control: 'slider',
          unit: '%',
          requiresFeatures: ['level'],
          constraintsFrom: { step: 'levelStep' },
          reflects: 'level',
        },
      ],
      // A motorised valve reports Transitioning while it moves: not yet a contradiction.
      effect: { value: 'state', requested: { const: 1 }, pending: [2] },
    },
    {
      kind: 'invoke',
      id: 'close',
      name: 'Close',
      labelKey: `${v}.commands.close`,
      cluster: 'valveConfigurationAndControl',
      commandId: COMMAND.valveConfigurationAndControl.close,
      args: [],
      control: 'button',
      effect: { value: 'state', requested: { const: 0 }, pending: [2] },
    },
  ],
  controlGroups: [{ key: 'valve', labelKey: `${v}.groups.valve`, commands: ['open', 'close'], reflects: 'state' }],
  safetyClass: 'non_safety',
  warning: 'nonSafety',
});

export const FAN_PROFILE = defineProfile({
  key: 'fan',
  group: 'actuator',
  labelKey: `${f}.label`,
  descriptionKey: `${f}.description`,
  clusters: { required: ['fanControl'], anyOf: [] },
  understoodFeatures: { fanControl: ['multiSpeed', 'auto'] },
  variants: [{ key: 'fan', labelKey: `${f}.variants.fan`, deviceTypes: [DEVICE_TYPE.fan] }],
  values: [
    {
      key: 'mode',
      type: 'enum',
      unit: null,
      labelKey: `${f}.values.mode`,
      sources: [{ cluster: 'fanControl', attribute: 'fanMode' }],
      presence: 'required',
      constraints: { enum: FAN_MODES },
    },
    {
      key: 'speed',
      type: 'number',
      unit: '%',
      labelKey: `${f}.values.speed`,
      sources: [{ cluster: 'fanControl', attribute: 'percentCurrent' }],
      presence: 'required',
      constraints: { min: 0, max: 100, step: 1 },
    },
    {
      key: 'speedSetting',
      type: 'number',
      unit: '%',
      labelKey: `${f}.values.speedSetting`,
      sources: [{ cluster: 'fanControl', attribute: 'percentSetting' }],
      presence: 'required',
      constraints: { min: 0, max: 100, step: 1 },
    },
    {
      key: 'modeSequence',
      type: 'number',
      unit: null,
      labelKey: `${f}.values.modeSequence`,
      sources: [{ cluster: 'fanControl', attribute: 'fanModeSequence' }],
      presence: 'optional',
      role: 'constraint',
      // The modes the sequence allows: limits the `mode` choices of setMode (constraintsFrom.options).
      converter: 'fanModeSequence',
    },
  ],
  primaryValue: 'mode',
  commands: [
    {
      kind: 'writeAttribute',
      id: 'setMode',
      name: 'FanMode',
      labelKey: `${f}.commands.setMode`,
      cluster: 'fanControl',
      write: { cluster: 'fanControl', attribute: 'fanMode' },
      control: 'modeSelect',
      args: [
        {
          name: 'mode',
          type: 'enum',
          required: true,
          labelKey: `${f}.values.mode`,
          control: 'modeSelect',
          options: FAN_MODES.map((key, value) => ({ value, key, labelKey: `profiles.fan.enum.${key}` })),
          constraintsFrom: { options: 'modeSequence' },
          reflects: 'mode',
        },
      ],
      effect: { value: 'mode', requested: { arg: 'mode' } },
    },
    {
      kind: 'writeAttribute',
      id: 'setSpeed',
      name: 'PercentSetting',
      labelKey: `${f}.commands.setSpeed`,
      cluster: 'fanControl',
      write: { cluster: 'fanControl', attribute: 'percentSetting' },
      control: 'slider',
      args: [
        {
          name: 'percent',
          type: 'integer',
          required: true,
          min: 0,
          max: 100,
          step: 1,
          labelKey: `${f}.values.speed`,
          control: 'slider',
          unit: '%',
          reflects: 'speedSetting',
        },
      ],
      effect: { value: 'speedSetting', requested: { arg: 'percent' } },
    },
  ],
  controlGroups: [
    { key: 'mode', labelKey: `${f}.groups.mode`, commands: ['setMode'], reflects: 'mode' },
    { key: 'speed', labelKey: `${f}.groups.speed`, commands: ['setSpeed'], reflects: 'speed' },
  ],
  safetyClass: 'non_safety',
  warning: 'nonSafety',
});
