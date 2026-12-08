// Colour and white-tone lights (Color Control): a colour temperature within the light's physical range, and with the
// matching features a hue/saturation or an XY colour. Only what the feature map supports is offered. Switching and
// dimming stay with the On/Off and dimmable profiles of the same endpoint.
import { COMMAND, DEVICE_TYPE } from './clusters';
import { defineProfile, type CommandArgument } from './types';

const p = 'profiles.colorLight';
/** Color Control ColorModeEnum, by wire value. */
export const COLOR_MODES = ['hueSaturation', 'xy', 'colorTemperature'] as const;
/** Color Control's transition time in 10ths of a second; 0 switches at once. */
const transitionTime: CommandArgument<never> = {
  name: 'transitionTime',
  type: 'integer',
  required: false,
  min: 0,
  max: 65534,
  labelKey: `${p}.args.transitionTime`,
  control: 'number',
  default: 0,
};
/** Sent with every Color Control command: no option overrides. */
const OPTIONS = { optionsMask: {}, optionsOverride: {} } as const;

export const COLOR_LIGHT_PROFILE = defineProfile({
  key: 'colorLight',
  group: 'actuator',
  labelKey: `${p}.label`,
  descriptionKey: `${p}.description`,
  clusters: { required: ['colorControl'], anyOf: [] },
  understoodFeatures: { colorControl: ['hueSaturation', 'xy', 'colorTemperature'] },
  variants: [
    { key: 'whiteTone', labelKey: `${p}.variants.whiteTone`, deviceTypes: [DEVICE_TYPE.colorTemperatureLight] },
    { key: 'color', labelKey: `${p}.variants.color`, deviceTypes: [DEVICE_TYPE.extendedColorLight] },
  ],
  values: [
    {
      key: 'colorMode',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.colorMode`,
      sources: [{ cluster: 'colorControl', attribute: 'colorMode' }],
      presence: 'required',
      constraints: { enum: COLOR_MODES },
    },
    {
      key: 'colorTemperature',
      type: 'number',
      unit: 'K',
      labelKey: `${p}.values.colorTemperature`,
      sources: [{ cluster: 'colorControl', attribute: 'colorTemperatureMireds' }],
      presence: 'expected',
      requiresFeatures: ['colorTemperature'],
      converter: 'miredKelvin',
    },
    {
      key: 'colorTemperatureMireds',
      type: 'number',
      unit: 'mired',
      labelKey: `${p}.values.colorTemperature`,
      sources: [{ cluster: 'colorControl', attribute: 'colorTemperatureMireds' }],
      presence: 'optional',
      requiresFeatures: ['colorTemperature'],
      role: 'constraint',
    },
    ...(['colorTempPhysicalMinMireds', 'colorTempPhysicalMaxMireds'] as const).map((attribute) => ({
      key: attribute,
      type: 'number' as const,
      unit: 'mired' as const,
      labelKey: `${p}.values.${attribute}`,
      sources: [{ cluster: 'colorControl' as const, attribute }],
      presence: 'optional' as const,
      requiresFeatures: ['colorTemperature'],
      role: 'constraint' as const,
    })),
    ...(['currentHue', 'currentSaturation'] as const).map((attribute) => ({
      key: attribute,
      type: 'number' as const,
      unit: null,
      labelKey: `${p}.values.${attribute}`,
      sources: [{ cluster: 'colorControl' as const, attribute }],
      presence: 'optional' as const,
      requiresFeatures: ['hueSaturation'],
      role: 'constraint' as const,
    })),
    ...(['currentX', 'currentY'] as const).map((attribute) => ({
      key: attribute,
      type: 'number' as const,
      unit: null,
      labelKey: `${p}.values.${attribute}`,
      sources: [{ cluster: 'colorControl' as const, attribute }],
      presence: 'optional' as const,
      requiresFeatures: ['xy'],
      role: 'constraint' as const,
    })),
  ],
  primaryValue: 'colorMode',
  commands: [
    {
      kind: 'invoke',
      id: 'moveToColorTemperature',
      name: 'MoveToColorTemperature',
      labelKey: `${p}.commands.moveToColorTemperature`,
      cluster: 'colorControl',
      commandId: COMMAND.colorControl.moveToColorTemperature,
      requiresFeatures: ['colorTemperature'],
      control: 'colorTemperature',
      fields: OPTIONS,
      args: [
        {
          name: 'colorTemperatureMireds',
          type: 'integer',
          required: true,
          // The cluster's range; the light's physical range narrows it, and a request outside is clamped to it.
          min: 1,
          max: 0xfeff,
          labelKey: `${p}.args.colorTemperature`,
          control: 'colorTemperature',
          converter: 'miredKelvin',
          unit: 'K',
          constraintsFrom: { min: 'colorTempPhysicalMinMireds', max: 'colorTempPhysicalMaxMireds' },
          reflects: 'colorTemperature',
        },
        transitionTime,
      ],
      effect: { value: 'colorTemperatureMireds', requested: { arg: 'colorTemperatureMireds' } },
    },
    {
      kind: 'invoke',
      id: 'moveToHueAndSaturation',
      name: 'MoveToHueAndSaturation',
      labelKey: `${p}.commands.moveToHueAndSaturation`,
      cluster: 'colorControl',
      commandId: COMMAND.colorControl.moveToHueAndSaturation,
      requiresFeatures: ['hueSaturation'],
      control: 'color',
      colorSpace: 'hs',
      fields: OPTIONS,
      args: [
        { name: 'hue', type: 'integer', required: true, min: 0, max: 254, labelKey: `${p}.args.hue` },
        { name: 'saturation', type: 'integer', required: true, min: 0, max: 254, labelKey: `${p}.args.saturation` },
        transitionTime,
      ],
      effect: { value: 'currentHue', requested: { arg: 'hue' } },
    },
    {
      kind: 'invoke',
      id: 'moveToColor',
      name: 'MoveToColor',
      labelKey: `${p}.commands.moveToColor`,
      cluster: 'colorControl',
      commandId: COMMAND.colorControl.moveToColor,
      requiresFeatures: ['xy'],
      control: 'color',
      colorSpace: 'xy',
      fields: OPTIONS,
      args: [
        { name: 'colorX', type: 'integer', required: true, min: 0, max: 0xfeff, labelKey: `${p}.args.colorX` },
        { name: 'colorY', type: 'integer', required: true, min: 0, max: 0xfeff, labelKey: `${p}.args.colorY` },
        transitionTime,
      ],
      effect: { value: 'currentX', requested: { arg: 'colorX' } },
    },
  ],
  controlGroups: [
    {
      key: 'whiteTone',
      labelKey: `${p}.groups.whiteTone`,
      commands: ['moveToColorTemperature'],
      reflects: 'colorTemperature',
    },
    { key: 'color', labelKey: `${p}.groups.color`, commands: ['moveToHueAndSaturation', 'moveToColor'] },
  ],
  safetyClass: 'non_safety',
  warning: 'nonSafety',
});
