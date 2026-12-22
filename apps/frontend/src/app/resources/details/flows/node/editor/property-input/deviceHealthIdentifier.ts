export interface DeviceHealthIdentifier {
  provider: string;
  deviceId: string;
}

const DEVICE_IDENTIFIER = /^device:([^:]+):(.+)$/;

/** The device a health check name stands for, `device:<provider>:<deviceId>` as device flows set it; else null. */
export function parseDeviceHealthIdentifier(value: unknown): DeviceHealthIdentifier | null {
  if (typeof value !== 'string') return null;
  const match = DEVICE_IDENTIFIER.exec(value);
  return match ? { provider: match[1], deviceId: match[2] } : null;
}

/** `ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET`, without loading the API client for it. */
const SET_HEALTH_NODE = 'output.resource.health.set';

/** Whether a setting is the check name of a "Set health state" node. */
export const isHealthCheckName = (nodeType: string, name: string): boolean =>
  nodeType === SET_HEALTH_NODE && name === 'identifier';
