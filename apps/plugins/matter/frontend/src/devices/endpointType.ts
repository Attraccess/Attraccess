// What a part (Matter endpoint) is, in everyday words: the i18n key of its label, whether it is worth naming, and the
// explanation for the parts that only serve the device. Pure; useEndpointLabel turns the keys into text.
// Device type IDs checked against the Matter Device Library (matter.js @matter/model 0.18 standard elements).

/** Device types of parts that serve the whole device; nobody needs to name them. */
export const UTILITY_DEVICE_TYPES = {
  rootNode: 0x0016,
  aggregator: 0x000e,
  powerSource: 0x0011,
  otaRequestor: 0x0012,
  otaProvider: 0x0014,
} as const;

const BRIDGED_NODE = 0x0013;

/** Matter device type ID → the `deviceType.*` label key. */
export const DEVICE_TYPE_LABELS: Readonly<Record<number, string>> = {
  0x0100: 'light', // On/Off Light
  0x0101: 'dimmableLight', // Dimmable Light
  0x010c: 'light', // Color Temperature Light
  0x010d: 'light', // Extended Color Light
  0x010a: 'socket', // On/Off Plug-in Unit
  0x010b: 'dimmableSocket', // Dimmable Plug-in Unit
  0x010f: 'builtInSwitch', // Mounted On/Off Control
  0x0110: 'builtInDimmer', // Mounted Dimmable Load Control
  0x0103: 'lightSwitch', // On/Off Light Switch
  0x0104: 'lightSwitch', // Dimmer Switch
  0x0105: 'lightSwitch', // Color Dimmer Switch
  0x000f: 'button', // Generic Switch
  0x000a: 'doorLock', // Door Lock
  0x0015: 'contactSensor', // Contact Sensor
  0x0107: 'presenceSensor', // Occupancy Sensor
  0x0302: 'temperatureSensor', // Temperature Sensor
  0x0307: 'humiditySensor', // Humidity Sensor
  0x0106: 'lightSensor', // Light Sensor
  0x0510: 'energyMeter', // Electrical Sensor
  0x050d: 'energyManagement', // Device Energy Management
  0x002b: 'fan', // Fan
  0x0202: 'blind', // Window Covering
  0x0301: 'thermostat', // Thermostat
  [BRIDGED_NODE]: 'bridgedDevice', // Bridged Node
  [UTILITY_DEVICE_TYPES.aggregator]: 'bridge',
  [UTILITY_DEVICE_TYPES.rootNode]: 'root',
  [UTILITY_DEVICE_TYPES.powerSource]: 'powerSource',
  [UTILITY_DEVICE_TYPES.otaRequestor]: 'softwareUpdates',
  [UTILITY_DEVICE_TYPES.otaProvider]: 'softwareUpdates',
};

const UTILITY_IDS = new Set<number>(Object.values(UTILITY_DEVICE_TYPES));

/** Only these say less about a part than its profile does. */
const isSecondary = (id: number) => UTILITY_IDS.has(id) || id === BRIDGED_NODE;

/** What the helpers read from a part. Every field may be missing: an older backend sends no type. */
export interface EndpointTypeInput {
  deviceTypes?: readonly { deviceTypeId: number }[] | null;
  profile?: string | null;
}

const typeIds = (endpoint: EndpointTypeInput) => (endpoint.deviceTypes ?? []).map((type) => type.deviceTypeId);

/** The i18n key of a profile's label. */
export const profileKey = (profile: string) => `profile.${profile}`;

/**
 * The utility type that names a utility part: the root before the others, a power source last, so the label and the
 * explanation always say the same, whatever order the device reports its types in.
 */
function utilityTypeOf(endpoint: EndpointTypeInput): number | undefined {
  if (!isUtilityEndpoint(endpoint)) return undefined;
  const ids = typeIds(endpoint);
  if (ids.includes(UTILITY_DEVICE_TYPES.rootNode)) return UTILITY_DEVICE_TYPES.rootNode;
  return ids.find((id) => id !== UTILITY_DEVICE_TYPES.powerSource) ?? ids[0];
}

/**
 * The i18n key of the part's everyday type label. The first known device type that does the part's own job; else, for
 * a part that only serves the device, its utility type (the root is "The device itself" even when its profile is
 * `battery`); else its profile (when it says more than `generic`); else a bridged node's type; else the honest unknown
 * label. Never a number.
 */
export function endpointTypeKey(endpoint: EndpointTypeInput): string {
  const known = typeIds(endpoint).filter((id) => DEVICE_TYPE_LABELS[id] !== undefined);
  const primary = known.find((id) => !isSecondary(id));
  if (primary !== undefined) return `deviceType.${DEVICE_TYPE_LABELS[primary]}`;
  const utility = utilityTypeOf(endpoint);
  if (utility !== undefined) return `deviceType.${DEVICE_TYPE_LABELS[utility]}`;
  if (endpoint.profile && endpoint.profile !== 'generic') return profileKey(endpoint.profile);
  if (known.length > 0) return `deviceType.${DEVICE_TYPE_LABELS[known[0]]}`;
  return 'deviceType.unknown';
}

/** Profiles each type label already says; their chip would only repeat it in other words. */
const PROFILES_SAID_BY_TYPE: Readonly<Record<string, readonly string[]>> = {
  'deviceType.builtInSwitch': ['onOff', 'on_off_actuator'],
  'deviceType.dimmableLight': ['dimmable', 'dimmable_actuator'],
  'deviceType.dimmableSocket': ['dimmable', 'dimmable_actuator'],
  'deviceType.builtInDimmer': ['dimmable', 'dimmable_actuator'],
  'deviceType.doorLock': ['lock'],
  'deviceType.contactSensor': ['contact', 'contact_sensor'],
  'deviceType.presenceSensor': ['occupancy', 'occupancy_sensor'],
  'deviceType.temperatureSensor': ['temperature'],
  'deviceType.humiditySensor': ['humidity'],
  'deviceType.energyMeter': ['electricalEnergy', 'electricalPower', 'power_meter'],
  'deviceType.bridge': ['bridge_aggregator'],
  'deviceType.powerSource': ['battery'],
};

/**
 * Whether the part's profile chip adds to its type label ("Socket" + "Switch"), decided on keys so it does not depend
 * on one language's wording. Never for `generic`, nor when the label already is the profile or says the same thing.
 */
export function showsProfileChip(endpoint: EndpointTypeInput): boolean {
  const profile = endpoint.profile;
  if (!profile || profile === 'generic') return false;
  const typeKey = endpointTypeKey(endpoint);
  if (typeKey === profileKey(profile)) return false;
  return !(PROFILES_SAID_BY_TYPE[typeKey] ?? []).includes(profile);
}

/** Every device type of the part only serves the device (root, bridge, power source, software updates). */
export function isUtilityEndpoint(endpoint: EndpointTypeInput): boolean {
  const ids = typeIds(endpoint);
  return ids.length > 0 && ids.every((id) => UTILITY_IDS.has(id));
}

/**
 * Whether the naming step offers the part. By device type, not by number: an endpoint 0 with a real function stays
 * nameable. A part of unknown type is offered, since nothing says it does not need a name.
 */
export const isNamingRelevant = (endpoint: EndpointTypeInput): boolean => !isUtilityEndpoint(endpoint);

/** The `deviceType.explain.*` key that says what a utility part is for, or null for any other part. */
export function utilityExplanationKey(endpoint: EndpointTypeInput): string | null {
  const utility = utilityTypeOf(endpoint);
  return utility === undefined ? null : `deviceType.explain.${DEVICE_TYPE_LABELS[utility]}`;
}
