import type {
  ResourceAttentionItem,
  ResourceSectionState,
  ResourceSectionSummary,
} from '@attraccess/plugins-frontend-sdk';
import type {
  ShellyMissingDevice,
  ShellyResourceDevice,
  ShellyResourceDevices,
  ShellyResourceFlowUse,
} from '../../../resource-devices-types';

export interface SectionText {
  t: (key: string, data?: Record<string, unknown>) => string;
}

export const SHELLY_PATH = '/shelly';

/** Each flow once, at its first node: a flow that names the device in several nodes is still one flow. */
export function distinctFlows(flows: ShellyResourceFlowUse[]): ShellyResourceFlowUse[] {
  const seen = new Set<string>();
  return flows.filter((flow) => {
    const key = flow.flowId === null ? `node-${flow.nodeId}` : `flow-${flow.flowId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The name of a flow that uses a device, by its id when it has none. */
export function flowLabel(flow: ShellyResourceFlowUse, { t }: SectionText): string {
  return flow.flowName
    ? t('resource.flow', { name: flow.flowName })
    : t('resource.flowWithoutName', { id: flow.flowId ?? '?' });
}

/** A protected device the control node cannot switch: no usable admin password is stored. */
export const passwordProblem = (device: ShellyResourceDevice): 'missing' | 'rejected' | null =>
  device.authState === 'required' && device.adminPasswordState !== 'stored' ? device.adminPasswordState : null;

function offlineItem(device: ShellyResourceDevice, { t }: SectionText): ResourceAttentionItem {
  return {
    id: `offline-${device.deviceId}`,
    severity: 'danger',
    title: t('resource.notReachable', { name: device.name }),
    detail: device.probeError ?? undefined,
    action: { label: t('resource.openShelly'), href: SHELLY_PATH },
  };
}

function passwordItem(device: ShellyResourceDevice, problem: 'missing' | 'rejected', { t }: SectionText) {
  return {
    id: `password-${device.deviceId}`,
    severity: 'warning',
    title: t(problem === 'missing' ? 'resource.passwordMissing' : 'resource.passwordRejected', { name: device.name }),
    detail: t(problem === 'missing' ? 'resource.passwordDetail' : 'resource.passwordRejectedDetail'),
    action: { label: t('resource.openShelly'), href: SHELLY_PATH },
  } satisfies ResourceAttentionItem;
}

function missingItem(missing: ShellyMissingDevice, text: SectionText): ResourceAttentionItem {
  const flows = distinctFlows(missing.flows)
    .map((flow) => flowLabel(flow, text))
    .join(', ');
  return {
    id: `missing-${missing.deviceId}`,
    severity: 'warning',
    title: text.t('resource.missingTitle'),
    detail: text.t('resource.missingDetail', { id: missing.deviceId, flows }),
    action: { label: text.t('resource.openFlow'), href: missing.flows[0].href },
  };
}

function attentionItems(data: ShellyResourceDevices, text: SectionText): ResourceAttentionItem[] {
  const offline = data.devices.filter((device) => device.reachability === 'offline');
  const passwords = data.devices.flatMap((device) => {
    const problem = passwordProblem(device);
    return problem ? [passwordItem(device, problem, text)] : [];
  });
  return [
    ...offline.map((device) => offlineItem(device, text)),
    ...passwords,
    ...data.missing.map((missing) => missingItem(missing, text)),
  ];
}

function hint(devices: ShellyResourceDevice[], { t }: SectionText): string | undefined {
  if (devices.length === 0) return undefined;
  if (devices.length > 3) return t('resource.deviceCount', { count: devices.length });
  return devices.map((device) => device.name).join(', ');
}

function summarize(data: ShellyResourceDevices, attention: number, text: SectionText): ResourceSectionSummary {
  const { t } = text;
  const offline = data.devices.filter((device) => device.reachability === 'offline').length;
  const base = { hint: hint(data.devices, text) };
  if (offline > 0) {
    const value = t('resource.offlineOf', { count: offline, total: data.devices.length });
    return { ...base, value, tone: 'danger', count: attention };
  }
  if (attention > 0)
    return { ...base, value: t('resource.problems', { count: attention }), tone: 'warning', count: attention };
  const online = data.devices.every((device) => device.reachability === 'online');
  return { ...base, value: t(online ? 'resource.online' : 'resource.unknown') };
}

/** Summary, attention entries and link of the resource page's Shelly tile. */
export function describeResourceSection(data: ShellyResourceDevices, text: SectionText): ResourceSectionState {
  const attention = attentionItems(data, text);
  return {
    summary: summarize(data, attention.length, text),
    attention,
    link: { label: text.t('resource.openShelly'), href: SHELLY_PATH },
  };
}

/** The last answer with every device's state unknown, for when polling fails: never keep claiming "online". */
export function withUnknownReachability(data: ShellyResourceDevices): ShellyResourceDevices {
  return {
    ...data,
    devices: data.devices.map((device) => ({ ...device, reachability: 'unknown', probeError: null })),
  };
}
