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

/** The `deviceType.explain.*` key of each utility device type. */
const UTILITY_EXPLANATIONS: Readonly<Record<number, string>> = {
  [UTILITY_DEVICE_TYPES.rootNode]: 'root',
  [UTILITY_DEVICE_TYPES.aggregator]: 'bridge',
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

/**
 * The i18n key of the part's everyday type label. The first known device type that does the part's own job, else its
 * profile (when it says more than `generic`), else a known utility or bridge type, else the honest unknown label. Never
 * a number.
 */
export function endpointTypeKey(endpoint: EndpointTypeInput): string {
  const known = typeIds(endpoint).filter((id) => DEVICE_TYPE_LABELS[id] !== undefined);
  const primary = known.find((id) => !isSecondary(id));
  if (primary !== undefined) return `deviceType.${DEVICE_TYPE_LABELS[primary]}`;
  if (endpoint.profile && endpoint.profile !== 'generic') return `profile.${endpoint.profile}`;
  if (known.length > 0) return `deviceType.${DEVICE_TYPE_LABELS[known[0]]}`;
  return 'deviceType.unknown';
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
  if (!isUtilityEndpoint(endpoint)) return null;
  const ids = typeIds(endpoint);
  const id = ids.find((candidate) => candidate !== UTILITY_DEVICE_TYPES.powerSource) ?? ids[0];
  return `deviceType.explain.${UTILITY_EXPLANATIONS[id]}`;
}
