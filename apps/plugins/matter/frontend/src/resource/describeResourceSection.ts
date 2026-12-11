import type {
  ResourceAttentionItem,
  ResourceSectionLink,
  ResourceSectionState,
  ResourceSectionSummary,
} from '@attraccess/plugins-frontend-sdk';
import type {
  MatterMissingDevice,
  MatterResourceBattery,
  MatterResourceDevice,
  MatterResourceDevices,
  MatterResourceFlowUse,
} from '../../../shared/resource-devices';
import { matterDevicePath, matterTabPath } from '../matterPaths';

export interface SectionText {
  t: (key: string, data?: Record<string, unknown>) => string;
  tExists: (key: string) => boolean;
  formatDateTime: (value: string) => string;
  /** A battery's charge, formatted like the battery chip. */
  formatPercent: (value: number) => string;
}

/** Health states that make a device unusable: shown in red. Sleeping and unknown are never a problem. */
const OFFLINE = new Set(['unreachable', 'faulted']);
export const isOffline = (device: MatterResourceDevice) => OFFLINE.has(device.health.state);

/** Each flow once, at its first node: a flow that names the device in several nodes is still one flow. */
export function distinctFlows(flows: MatterResourceFlowUse[]): MatterResourceFlowUse[] {
  const seen = new Set<string>();
  return flows.filter((flow) => {
    const key = flow.flowId === null ? `node-${flow.flowNodeId}` : `flow-${flow.flowId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The name of a flow that uses a device, by its id when it has none. */
export function flowLabel(flow: MatterResourceFlowUse, { t }: Pick<SectionText, 't'>): string {
  return flow.flowName
    ? t('resource.flow', { name: flow.flowName })
    : t('resource.flowWithoutName', { id: flow.flowId ?? '?' });
}

/** The fault as the device page explains it, else its code. */
function faultText({ code }: { code: string }, { t, tExists }: SectionText): string {
  const key = `devices.health.fault.${code}`;
  return tExists(key) ? t(key) : code;
}

function healthDetail(device: MatterResourceDevice, text: SectionText): string | undefined {
  const { t, formatDateTime } = text;
  if (device.health.state === 'faulted' && device.health.fault) return faultText(device.health.fault, text);
  const contact = device.health.lastContactAt;
  return contact ? t('resource.lastContact', { time: formatDateTime(contact) }) : undefined;
}

function healthItem(device: MatterResourceDevice, text: SectionText): ResourceAttentionItem | null {
  const { state } = device.health;
  if (state !== 'unreachable' && state !== 'faulted' && state !== 'stale') return null;
  return {
    id: `${state}-${device.nodeId}`,
    severity: state === 'stale' ? 'warning' : 'danger',
    title: text.t(`resource.${state}`, { name: device.name }),
    detail: healthDetail(device, text),
    action: { label: text.t('resource.openDevice'), href: matterDevicePath(device.nodeId) },
  };
}

function batteryDetail(battery: MatterResourceBattery, { t, formatPercent }: SectionText): string | undefined {
  if (battery.percent !== null) return t('resource.batteryPercent', { percent: formatPercent(battery.percent) });
  if (battery.chargeLevel) return t('resource.batteryLevel', { level: t(`profiles.enum.${battery.chargeLevel}`) });
  return undefined;
}

function batteryItems(device: MatterResourceDevice, text: SectionText): ResourceAttentionItem[] {
  return device.batteries
    .filter((battery) => battery.attention)
    .map((battery) => ({
      id: `battery-${device.nodeId}-${battery.endpointId}`,
      severity: 'warning',
      title: text.t('resource.battery', { name: battery.name }),
      detail: batteryDetail(battery, text),
      action: { label: text.t('resource.openDevice'), href: matterDevicePath(device.nodeId) },
    }));
}

function missingItem(missing: MatterMissingDevice, text: SectionText): ResourceAttentionItem {
  const flows = distinctFlows(missing.flows)
    .map((flow) => flowLabel(flow, text))
    .join(', ');
  return {
    id: `missing-${missing.nodeId}`,
    severity: 'warning',
    title: text.t('resource.missingTitle'),
    detail: text.t('resource.missingDetail', { id: missing.nodeId, flows }),
    action: { label: text.t('resource.openFlow'), href: missing.flows[0].href },
  };
}

/** Red items first, then the warnings, then devices no longer in the fabric. */
function attentionItems(data: MatterResourceDevices, text: SectionText): ResourceAttentionItem[] {
  const health = data.devices.flatMap((device) => healthItem(device, text) ?? []);
  return [
    ...health.filter((item) => item.severity === 'danger'),
    ...health.filter((item) => item.severity !== 'danger'),
    ...data.devices.flatMap((device) => batteryItems(device, text)),
    ...data.missing.map((missing) => missingItem(missing, text)),
  ];
}

function hint(devices: MatterResourceDevice[], { t }: SectionText): string | undefined {
  if (devices.length === 0) return undefined;
  if (devices.length > 3) return t('resource.deviceCount', { count: devices.length });
  return devices.map((device) => device.name).join(', ');
}

function summarize(data: MatterResourceDevices, attention: number, text: SectionText): ResourceSectionSummary {
  const { t } = text;
  const offline = data.devices.filter(isOffline).length;
  const base = { hint: hint(data.devices, text) };
  if (offline > 0) {
    const value = t('resource.offlineOf', { count: offline, total: data.devices.length });
    return { ...base, value, tone: 'danger', count: attention };
  }
  if (attention > 0) {
    return { ...base, value: t('resource.problems', { count: attention }), tone: 'warning', count: attention };
  }
  const known = data.devices.every((device) => device.health.state !== 'unknown');
  return { ...base, value: t(known ? 'resource.online' : 'resource.unknown') };
}

/** The one device's page when the resource uses exactly one, else the devices tab. */
function sectionLink(devices: MatterResourceDevice[], { t }: SectionText): ResourceSectionLink {
  return devices.length === 1
    ? { label: t('resource.openDevice'), href: matterDevicePath(devices[0].nodeId) }
    : { label: t('resource.openDevices'), href: matterTabPath('devices') };
}

/** Summary, attention entries and link of the resource page's Matter tile. */
export function describeResourceSection(data: MatterResourceDevices, text: SectionText): ResourceSectionState {
  const attention = attentionItems(data, text);
  return {
    summary: summarize(data, attention.length, text),
    attention,
    link: sectionLink(data.devices, text),
  };
}

/** The last answer with every device's health unknown, for when polling fails: never keep claiming "online". */
export function withUnknownHealth(data: MatterResourceDevices): MatterResourceDevices {
  return {
    ...data,
    devices: data.devices.map((device) => ({
      ...device,
      health: { state: 'unknown', since: null, lastContactAt: null, fault: null },
      batteries: [],
    })),
  };
}
