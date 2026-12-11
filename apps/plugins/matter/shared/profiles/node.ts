// Node-level profiles shown per endpoint: reachability (the Reachable attribute, combined with node health) and
// health (the node's health plus the quality of the endpoint's values).
import type { ProfileDefinition } from './types';

/**
 * OperationalCredentials (0x003E) CommissionedFabrics (0x0003): how many fabrics (administrators) the device has. No
 * profile reads it: the backend records its changes in the device history, so the contract's profile attribute set must
 * keep it.
 */
export const COMMISSIONED_FABRICS = { clusterId: 0x003e, attributeId: 0x0003 } as const;

/** The node health states, as the enum of the health profile (`HEALTH_STATES` of shared/devices is this list). */
export const HEALTH_VALUES = ['reachable', 'sleeping', 'stale', 'unreachable', 'faulted', 'unknown'] as const;
/** The worst quality among an endpoint's values, `unknown` when none was reported. */
export const VALUE_QUALITY_VALUES = ['good', 'uncertain', 'fault', 'unavailable', 'unknown'] as const;

/**
 * Bridged Device Basic Information `Reachable` on a bridged endpoint, or Basic Information `Reachable` on the root
 * endpoint 0. A node that is unreachable is not reachable whatever the attribute last said.
 */
export const REACHABILITY_PROFILE: ProfileDefinition = {
  key: 'reachability',
  group: 'reachability',
  labelKey: 'profiles.reachability.label',
  descriptionKey: 'profiles.reachability.description',
  clusters: { required: [], anyOf: ['bridgedDeviceBasicInformation', 'basicInformation'] },
  understoodFeatures: {},
  variants: [],
  values: [
    {
      key: 'reachable',
      type: 'boolean',
      unit: null,
      labelKey: 'profiles.reachability.values.reachable',
      sources: [
        { cluster: 'bridgedDeviceBasicInformation', attribute: 'reachable' },
        { cluster: 'basicInformation', attribute: 'reachable' },
      ],
      presence: 'optional',
      derive: 'reachable',
    },
  ],
  primaryValue: 'reachable',
  commands: [],
  safetyClass: 'non_safety',
};

/** Every endpoint has it: the health of its node and the quality of its own values. No cluster is needed. */
export const HEALTH_PROFILE: ProfileDefinition = {
  key: 'health',
  group: 'health',
  labelKey: 'profiles.health.label',
  descriptionKey: 'profiles.health.description',
  clusters: { required: [], anyOf: [] },
  understoodFeatures: {},
  variants: [],
  values: [
    {
      key: 'state',
      type: 'enum',
      unit: null,
      labelKey: 'profiles.health.values.state',
      sources: [],
      presence: 'required',
      derive: 'healthState',
      constraints: { enum: HEALTH_VALUES },
    },
    {
      key: 'valueQuality',
      type: 'enum',
      unit: null,
      labelKey: 'profiles.health.values.valueQuality',
      sources: [],
      presence: 'required',
      derive: 'valueQuality',
      constraints: { enum: VALUE_QUALITY_VALUES },
    },
  ],
  primaryValue: 'state',
  commands: [],
  safetyClass: 'non_safety',
};
