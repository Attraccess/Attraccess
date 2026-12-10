import type {
  ResourceAttentionItem,
  ResourceSectionLink,
  ResourceSectionState,
  ResourceSectionSummary,
} from '@attraccess/plugins-frontend-sdk';
import type { WagoResourceDiagnostics } from '../../../diagnostics-types';
import {
  controllerPath,
  nodeProblems,
  type ResourceController,
  type ResourceReference,
} from './resourceDiagnosticsModel';

interface Text {
  t: (key: string, data?: Record<string, unknown>) => string;
  formatDateTime: (value: string) => string;
}

function offlineItem(controller: ResourceController, { t, formatDateTime }: Text): ResourceAttentionItem {
  return {
    id: `offline-${controller.controllerId}`,
    severity: 'danger',
    title: t('diagnostics.section.notReachable', { name: controller.name }),
    detail: controller.since
      ? t('diagnostics.section.lastHeard', { time: formatDateTime(controller.since) })
      : undefined,
    action: { label: t('diagnostics.section.openController'), href: controllerPath(controller.controllerId) },
  };
}

function conflictNames(node: ResourceReference, { t }: Text): string {
  return [
    ...node.conflictResources.map((resource) =>
      t('diagnostics.resourceFlow', { resource: resource.name, flow: resource.flowName ?? `#${resource.flowId}` }),
    ),
    ...node.conflictFlows.map((flow) => t('diagnostics.globalFlow', { flow: flow.name ?? `#${flow.id}` })),
  ].join(', ');
}

function nodeItems(controller: ResourceController, node: ResourceReference, text: Text): ResourceAttentionItem[] {
  const { t } = text;
  const where = t('diagnostics.section.node', { node: node.nodeId, controller: controller.name });
  const item = (kind: string, title: string, detail: string): ResourceAttentionItem => ({
    id: `${kind}-${controller.controllerId}-${node.nodeId}`,
    severity: 'warning',
    title,
    detail: `${where}: ${detail}`,
    action: { label: t('diagnostics.openFlow'), href: node.href },
  });
  const items: ResourceAttentionItem[] = [];
  if (node.invalid)
    items.push(item('missing', t('diagnostics.section.missingChannelTitle'), t('diagnostics.channelMissing')));
  if (node.conflict)
    items.push(
      item(
        'conflict',
        t('diagnostics.section.conflictTitle'),
        `${t('diagnostics.alsoSwitched')} ${conflictNames(node, text)}`,
      ),
    );
  return items;
}

function controllerItems(controller: ResourceController, text: Text): ResourceAttentionItem[] {
  const items = nodeProblems(controller).flatMap((node) => nodeItems(controller, node, text));
  if (!controller.unavailable) return items;
  const unavailable: ResourceAttentionItem = {
    id: `unavailable-${controller.controllerId}`,
    severity: 'warning',
    title: text.t('diagnostics.section.unavailableTitle', { name: controller.name }),
    action: { label: text.t('diagnostics.section.openController'), href: controllerPath(controller.controllerId) },
  };
  return [unavailable, ...items];
}

function setupProblems(resourceId: number, data: WagoResourceDiagnostics, text: Text): ResourceAttentionItem[] {
  const items = data.controllers.flatMap((controller) => controllerItems(controller, text));
  if (data.invalidControllerReferences === 0) return items;
  return [
    ...items,
    {
      id: 'invalid-controllers',
      severity: 'warning',
      title: text.t('diagnostics.section.invalidControllersTitle'),
      detail: text.t('diagnostics.invalidControllers', { count: data.invalidControllerReferences }),
      action: { label: text.t('diagnostics.openFlow'), href: `/resources/${resourceId}/flows` },
    },
  ];
}

function incompleteItems(data: WagoResourceDiagnostics, { t }: Text): ResourceAttentionItem[] {
  if (!data.truncated && !data.controllers.some((controller) => controller.referencesTruncated)) return [];
  return [
    {
      id: 'incomplete',
      severity: 'accent',
      title: t('diagnostics.section.incompleteTitle'),
      detail: t('diagnostics.tooMany'),
    },
  ];
}

const names = (controllers: ResourceController[]) =>
  controllers.map((controller) => controller.name).join(', ') || undefined;

/** Unreachable controllers first, then setup problems, then the connection state. */
function summarize(
  controllers: ResourceController[],
  offline: ResourceController[],
  problems: number,
  { t }: Text,
): ResourceSectionSummary {
  if (offline.length)
    return {
      value: t('diagnostics.section.offline'),
      hint: names(offline),
      tone: 'danger',
      count: offline.length + problems,
    };
  const hint = names(controllers);
  if (problems)
    return {
      value: t('diagnostics.section.setupProblems', { count: problems }),
      hint,
      tone: 'warning',
      count: problems,
    };
  const online = controllers.length > 0 && controllers.every((controller) => controller.status === 'online');
  return { value: t(online ? 'diagnostics.section.online' : 'diagnostics.section.unknown'), hint };
}

function sectionLink(controllers: ResourceController[], { t }: Text): ResourceSectionLink {
  return controllers.length === 1
    ? { label: t('diagnostics.section.openController'), href: controllerPath(controllers[0].controllerId) }
    : { label: t('diagnostics.section.openControllers'), href: '/wago' };
}

/** Summary, attention entries and link of the resource section. */
export function describeResourceSection(
  resourceId: number,
  data: WagoResourceDiagnostics,
  text: Text,
): ResourceSectionState {
  const offline = data.controllers.filter((controller) => controller.status === 'offline');
  const problems = setupProblems(resourceId, data, text);
  return {
    summary: summarize(data.controllers, offline, problems.length, text),
    attention: [
      ...offline.map((controller) => offlineItem(controller, text)),
      ...problems,
      ...incompleteItems(data, text),
    ],
    link: sectionLink(data.controllers, text),
  };
}

/** The last answer with every connection unknown, for when polling fails: never keep claiming "online". */
export function withUnknownConnections(data: WagoResourceDiagnostics): WagoResourceDiagnostics {
  return {
    ...data,
    controllers: data.controllers.map((controller) => ({ ...controller, status: 'unknown', since: null })),
  };
}
