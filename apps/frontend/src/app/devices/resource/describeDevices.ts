import type { ResourceDeviceDto, ResourceDeviceNodeDto } from '@attraccess/react-query-client';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { flowEditorPath } from '../../resources/details/flows/flowOwner';
import { attentionTone } from '../../resources/details/overview/model/attention';
import type { SectionAttentionItem, SectionState } from '../../resources/details/overview/model/types';
import { deviceReasonText } from '@attraccess/application-models';
import { deviceHealthKey } from '../shared/deviceHealthKey';
import { deviceName } from '../shared/deviceName';
import { devicePath, DEVICES_PATH } from '../shared/devicePaths';

interface DescribeContext {
  resourceId: number;
  t: TFunction;
  tShared: TFunction;
  language: 'en' | 'de';
}

/** Up to this many devices are named on the tile; more are only counted. */
const MOST_NAMED = 3;

export const nodePath = (resourceId: number, { flowId, nodeId }: ResourceDeviceNodeDto): string =>
  `${flowEditorPath({ resourceId, flowId })}?node=${encodeURIComponent(nodeId)}`;

/** Each flow once, at its first node that uses the device. */
export function distinctFlows(nodes: readonly ResourceDeviceNodeDto[]): ResourceDeviceNodeDto[] {
  return nodes.filter(({ flowId }, index) => nodes.findIndex((node) => node.flowId === flowId) === index);
}

const isUnreachable = ({ health, missing }: ResourceDeviceDto) => !missing && health.state === 'unreachable';
const isFaulted = ({ health, missing }: ResourceDeviceDto) => !missing && health.state === 'faulted';
/** A fault the provider explains itself, such as a missing password, is told only once. */
const isDown = (device: ResourceDeviceDto) =>
  isUnreachable(device) || (isFaulted(device) && device.attention.length === 0);

function missingItem(device: ResourceDeviceDto, context: DescribeContext): SectionAttentionItem {
  const { t, tShared, resourceId } = context;
  const affected = device.nodes.filter(({ missing }) => missing);
  const nodes = affected.length > 0 ? affected : device.nodes;
  // While every flow with it is switched off, nothing fails.
  const isUsed = nodes.some(({ flowEnabled }) => flowEnabled);
  const flows = distinctFlows(nodes)
    .map(({ flowName }) => flowName)
    .join(', ');
  const [first] = nodes;
  return {
    id: `missing-${device.provider}-${device.id}`,
    severity: isUsed ? 'warning' : 'accent',
    title: t('missingTitle', { name: deviceName(device, tShared), reason: tShared(`missing.${device.missing}`) }),
    detail: t(isUsed ? 'missingDetail' : 'missingDetailOff', { flows }),
    action: first && { label: t('openFlow'), href: nodePath(resourceId, first) },
  };
}

function downItem(device: ResourceDeviceDto, { t, language }: DescribeContext): SectionAttentionItem {
  const isUsed = device.nodes.some(({ flowEnabled }) => flowEnabled);
  return {
    id: `health-${device.provider}-${device.id}`,
    severity: isUsed ? 'danger' : 'accent',
    title: t(device.health.state === 'faulted' ? 'faultedTitle' : 'unreachableTitle', { name: device.name }),
    detail: deviceReasonText(device.health.reason, language) ?? undefined,
    action: { label: t('openDevice'), href: devicePath(device) },
  };
}

/** What somebody should look at, most of it with a way to the place where it can be solved. */
export function deviceAttention(
  devices: readonly ResourceDeviceDto[],
  context: DescribeContext,
): SectionAttentionItem[] {
  const { t, language } = context;
  return devices.flatMap((device) => [
    ...(device.missing ? [missingItem(device, context)] : []),
    ...(isDown(device) ? [downItem(device, context)] : []),
    ...device.attention.map((item): SectionAttentionItem => ({
      id: `${device.provider}-${device.id}-${item.key}`,
      severity: item.severity === 'info' ? 'accent' : item.severity,
      title: t('attentionTitle', { name: device.name, text: item.text[language] }),
      action: { label: t(item.link ? 'look' : 'openDevice'), href: item.link ?? devicePath(device) },
    })),
  ]);
}

function summaryValue(devices: readonly ResourceDeviceDto[], problems: number, { t }: DescribeContext): string {
  const down = devices.filter(isUnreachable).length;
  if (down > 0) return t('notReachable', { count: down, total: devices.length });
  if (problems > 0) return t('problems', { count: problems });
  // No problem while somebody uses the iPad, but it cannot be locked then either.
  const closed = devices.filter((device) => deviceHealthKey(device) === 'appClosed').length;
  if (closed > 0) return t('appClosed', { count: closed, total: devices.length });
  const isKnown = devices.every(({ health }) => health.state === 'reachable' || health.state === 'sleeping');
  return t(isKnown ? 'allReachable' : 'someUnknown');
}

/** What the tile says about the devices of a resource. */
export function describeDevices(devices: readonly ResourceDeviceDto[], context: DescribeContext): SectionState {
  const { t, tShared } = context;
  const attention = deviceAttention(devices, context);
  // A hint is no problem: nothing has to be done about it.
  const problems = attention.filter(({ severity }) => severity !== 'accent');
  return {
    attention,
    summary: {
      value: summaryValue(devices, problems.length, context),
      hint:
        devices.length > MOST_NAMED
          ? t('count', { count: devices.length })
          : devices.map((device) => deviceName(device, tShared)).join(', '),
      ...(problems.length > 0 && { count: problems.length, tone: attentionTone(problems) }),
    },
    link: { label: t('link'), href: DEVICES_PATH },
  };
}
