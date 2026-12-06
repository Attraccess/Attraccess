// Actuator profiles: On/Off (relay, plug, light) and its level-control extension. Both are convenience switching and
// `non_safety`: an On command is never a machine-safety authorization.
import { COMMAND, DEVICE_TYPE } from './clusters';
import type { ProfileDefinition } from './types';

const on = 'profiles.onOff';
const dim = 'profiles.dimmable';

export const ON_OFF_PROFILE: ProfileDefinition = {
  key: 'onOff',
  group: 'actuator',
  labelKey: `${on}.label`,
  descriptionKey: `${on}.description`,
  clusters: { required: ['onOff'], anyOf: [] },
  understoodFeatures: { onOff: ['lighting', 'deadFrontBehavior', 'offOnly'] },
  variants: [
    // The dimmable device types switch the same load, so their On/Off reads as the same variant.
    {
      key: 'plug',
      labelKey: `${on}.variants.plug`,
      deviceTypes: [DEVICE_TYPE.onOffPlugInUnit, DEVICE_TYPE.dimmablePlugInUnit],
    },
    {
      key: 'light',
      labelKey: `${on}.variants.light`,
      deviceTypes: [DEVICE_TYPE.onOffLight, DEVICE_TYPE.dimmableLight],
    },
    {
      key: 'relay',
      labelKey: `${on}.variants.relay`,
      deviceTypes: [DEVICE_TYPE.mountedOnOffControl, DEVICE_TYPE.mountedDimmableLoadControl],
    },
  ],
  values: [
    {
      key: 'on',
      type: 'boolean',
      unit: null,
      labelKey: `${on}.values.on`,
      sources: [{ cluster: 'onOff', attribute: 'onOff' }],
      presence: 'required',
    },
  ],
  primaryValue: 'on',
  commands: [
    {
      id: 'on',
      name: 'On',
      labelKey: `${on}.commands.on`,
      cluster: 'onOff',
      commandId: COMMAND.onOff.on,
      args: [],
      excludedByFeature: 'offOnly',
      confirmation: 'power-on',
    },
    {
      id: 'off',
      name: 'Off',
      labelKey: `${on}.commands.off`,
      cluster: 'onOff',
      commandId: COMMAND.onOff.off,
      args: [],
    },
    {
      id: 'toggle',
      name: 'Toggle',
      labelKey: `${on}.commands.toggle`,
      cluster: 'onOff',
      commandId: COMMAND.onOff.toggle,
      args: [],
      excludedByFeature: 'offOnly',
      confirmation: 'power-on',
    },
  ],
  safetyClass: 'non_safety',
};

/** Level Control's CurrentLevel range; dimming beyond the existing behaviour is out of scope. */
const LEVEL = { min: 0, max: 254, step: 1 } as const;

export const DIMMABLE_PROFILE: ProfileDefinition = {
  key: 'dimmable',
  group: 'actuator',
  labelKey: `${dim}.label`,
  descriptionKey: `${dim}.description`,
  clusters: { required: ['onOff', 'levelControl'], anyOf: [] },
  understoodFeatures: { levelControl: ['onOff', 'lighting'] },
  variants: [
    { key: 'light', labelKey: `${dim}.variants.light`, deviceTypes: [DEVICE_TYPE.dimmableLight] },
    { key: 'plug', labelKey: `${dim}.variants.plug`, deviceTypes: [DEVICE_TYPE.dimmablePlugInUnit] },
    {
      key: 'loadControl',
      labelKey: `${dim}.variants.loadControl`,
      deviceTypes: [DEVICE_TYPE.mountedDimmableLoadControl],
    },
  ],
  values: [
    {
      key: 'level',
      type: 'number',
      unit: null,
      labelKey: `${dim}.values.level`,
      sources: [{ cluster: 'levelControl', attribute: 'currentLevel' }],
      presence: 'required',
      constraints: LEVEL,
    },
  ],
  primaryValue: 'level',
  commands: [
    {
      id: 'moveToLevelWithOnOff',
      name: 'MoveToLevelWithOnOff',
      labelKey: `${dim}.commands.moveToLevelWithOnOff`,
      cluster: 'levelControl',
      commandId: COMMAND.levelControl.moveToLevelWithOnOff,
      confirmation: 'power-on',
      args: [
        {
          name: 'level',
          type: 'integer',
          required: true,
          min: LEVEL.min,
          max: LEVEL.max,
          labelKey: `${dim}.values.level`,
        },
        {
          name: 'transitionTime',
          type: 'integer',
          required: false,
          min: 0,
          max: 65534,
          labelKey: `${dim}.args.transitionTime`,
        },
      ],
    },
  ],
  safetyClass: 'non_safety',
};
