// Window coverings (blinds, shades, awnings): open, close, stop, and with the position-aware features a lift or tilt
// position. A position command is confirmed by the target position the device reports at once, not by the slower
// current position.
import { COMMAND, DEVICE_TYPE } from './clusters';
import { defineProfile, type ValueDefinition } from './types';

const p = 'profiles.windowCovering';
/** Positions are 100ths of a percent on the wire: 0 is fully open, 10 000 fully closed. */
const PERCENT_100THS = { min: 0, max: 10_000, step: 1 } as const;
/**
 * The target lift position exists only with these: without them nothing confirms Up or Down, which are then sent and end
 * unconfirmed once the device accepted them.
 */
const LIFT_TARGET_FEATURES = ['lift', 'positionAwareLift'] as const;

const position = (
  key: string,
  attribute:
    | 'currentPositionLiftPercent100ths'
    | 'currentPositionTiltPercent100ths'
    | 'targetPositionLiftPercent100ths'
    | 'targetPositionTiltPercent100ths',
  features: readonly string[],
  role?: 'constraint',
): ValueDefinition => ({
  key,
  type: 'number',
  unit: '%',
  labelKey: `${p}.values.${key}`,
  sources: [{ cluster: 'windowCovering', attribute }],
  presence: role ? 'optional' : 'expected',
  requiresFeatures: features,
  converter: 'percent100ths',
  constraints: { min: 0, max: 100, step: 0.01 },
  ...(role ? { role } : {}),
});

export const WINDOW_COVERING_PROFILE = defineProfile({
  key: 'windowCovering',
  group: 'actuator',
  labelKey: `${p}.label`,
  descriptionKey: `${p}.description`,
  clusters: { required: ['windowCovering'], anyOf: [] },
  understoodFeatures: { windowCovering: ['lift', 'tilt', 'positionAwareLift', 'positionAwareTilt'] },
  variants: [
    { key: 'windowCovering', labelKey: `${p}.variants.windowCovering`, deviceTypes: [DEVICE_TYPE.windowCovering] },
  ],
  values: [
    position('liftPosition', 'currentPositionLiftPercent100ths', LIFT_TARGET_FEATURES),
    position('tiltPosition', 'currentPositionTiltPercent100ths', ['tilt', 'positionAwareTilt']),
    {
      key: 'movement',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.movement`,
      sources: [{ cluster: 'windowCovering', attribute: 'operationalStatus' }],
      presence: 'required',
      converter: 'movement',
      constraints: { enum: ['stopped', 'moving'] },
    },
    position('liftTarget', 'targetPositionLiftPercent100ths', LIFT_TARGET_FEATURES, 'constraint'),
    position('tiltTarget', 'targetPositionTiltPercent100ths', ['tilt', 'positionAwareTilt'], 'constraint'),
  ],
  primaryValue: 'liftPosition',
  commands: [
    {
      kind: 'invoke',
      id: 'upOrOpen',
      name: 'UpOrOpen',
      labelKey: `${p}.commands.upOrOpen`,
      cluster: 'windowCovering',
      commandId: COMMAND.windowCovering.upOrOpen,
      args: [],
      control: 'button',
      effect: { value: 'liftTarget', requested: { const: 0 }, requiresFeatures: LIFT_TARGET_FEATURES },
    },
    {
      kind: 'invoke',
      id: 'downOrClose',
      name: 'DownOrClose',
      labelKey: `${p}.commands.downOrClose`,
      cluster: 'windowCovering',
      commandId: COMMAND.windowCovering.downOrClose,
      args: [],
      control: 'button',
      effect: { value: 'liftTarget', requested: { const: 10_000 }, requiresFeatures: LIFT_TARGET_FEATURES },
    },
    {
      kind: 'invoke',
      id: 'stopMotion',
      name: 'StopMotion',
      labelKey: `${p}.commands.stopMotion`,
      cluster: 'windowCovering',
      commandId: COMMAND.windowCovering.stopMotion,
      args: [],
      control: 'button',
      // Stopped: every field of OperationalStatus is 0 (matter.js reports the bitmap as an object of its fields).
      effect: { value: 'movement', requested: { const: { global: 0, lift: 0, tilt: 0 } }, also: [0] },
    },
    {
      kind: 'invoke',
      id: 'goToLiftPercentage',
      name: 'GoToLiftPercentage',
      labelKey: `${p}.commands.goToLiftPercentage`,
      cluster: 'windowCovering',
      commandId: COMMAND.windowCovering.goToLiftPercentage,
      requiresFeatures: LIFT_TARGET_FEATURES,
      control: 'position',
      args: [
        {
          name: 'liftPercent100thsValue',
          type: 'integer',
          required: true,
          ...PERCENT_100THS,
          labelKey: `${p}.args.lift`,
          control: 'position',
          converter: 'percent100ths',
          unit: '%',
          reflects: 'liftPosition',
        },
      ],
      effect: { value: 'liftTarget', requested: { arg: 'liftPercent100thsValue' } },
    },
    {
      kind: 'invoke',
      id: 'goToTiltPercentage',
      name: 'GoToTiltPercentage',
      labelKey: `${p}.commands.goToTiltPercentage`,
      cluster: 'windowCovering',
      commandId: COMMAND.windowCovering.goToTiltPercentage,
      requiresFeatures: ['tilt', 'positionAwareTilt'],
      control: 'position',
      args: [
        {
          name: 'tiltPercent100thsValue',
          type: 'integer',
          required: true,
          ...PERCENT_100THS,
          labelKey: `${p}.args.tilt`,
          control: 'position',
          converter: 'percent100ths',
          unit: '%',
          reflects: 'tiltPosition',
        },
      ],
      effect: { value: 'tiltTarget', requested: { arg: 'tiltPercent100thsValue' } },
    },
  ],
  controlGroups: [
    {
      key: 'position',
      labelKey: `${p}.groups.position`,
      commands: ['goToLiftPercentage', 'upOrOpen', 'downOrClose', 'stopMotion'],
      reflects: 'liftPosition',
    },
    { key: 'tilt', labelKey: `${p}.groups.tilt`, commands: ['goToTiltPercentage'], reflects: 'tiltPosition' },
  ],
  safetyClass: 'non_safety',
  warning: 'nonSafety',
});
