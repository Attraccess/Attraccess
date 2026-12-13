import type { PluginScadaMetricDefinition, PluginScadaTarget, PluginScadaValue } from '@attraccess/plugins-backend-sdk';
import type { WagoControllerSummary } from '../controllers/model';
import type { WagoFlowNode } from '../devices/flow-nodes';

export interface WagoScadaPublication {
  target: PluginScadaTarget;
  metrics: PluginScadaMetricDefinition[];
  values: Record<string, PluginScadaValue>;
}

const metric = (
  name: string,
  type: PluginScadaMetricDefinition['type'],
  en: string,
  de: string,
): PluginScadaMetricDefinition => ({ name, type, description: { en, de }, personal: false });

const DEVICE_METRICS = [
  metric('Info/Name', 'String', 'Name of the CC100 controller', 'Name des CC100-Controllers'),
  metric('Online', 'Boolean', 'True while the connectivity is "online"', 'Wahr, solange die Verbindung "online" ist'),
  metric(
    'Connectivity',
    'String',
    'online, stale, untrusted, runtime_check or runtime_update',
    'online, stale, untrusted, runtime_check oder runtime_update',
  ),
];
const RUNTIME_VERSION = metric(
  'RuntimeVersion',
  'String',
  'Version of the runtime on the controller, while known',
  'Version der Laufzeit auf dem Controller, solange bekannt',
);
const CONTROLLER_ONLINE = metric(
  'ControllerOnline',
  'Boolean',
  'True while every CC100 controller that drives this resource is online',
  'Wahr, solange jeder CC100-Controller dieser Ressource online ist',
);

/**
 * A controller is published once it has been claimed. A controller that only announced itself is not: anyone on the
 * broker could fill the SCADA with devices.
 */
const isPublished = (controller: WagoControllerSummary): boolean =>
  controller.trustState === 'claimed' || Boolean(controller.name);

function controllerPublication(controller: WagoControllerSummary): WagoScadaPublication {
  return {
    target: { deviceKey: `cc100-${controller.id}` },
    metrics: controller.runtimeVersion ? [...DEVICE_METRICS, RUNTIME_VERSION] : DEVICE_METRICS,
    values: {
      'Info/Name': controller.name || controller.hardwareId,
      Online: controller.connectivity === 'online',
      Connectivity: controller.connectivity,
      ...(controller.runtimeVersion ? { RuntimeVersion: controller.runtimeVersion } : {}),
    },
  };
}

/** The controller devices, and the resources whose flows use a controller. */
export function wagoScadaPublications(
  controllers: WagoControllerSummary[],
  nodes: Pick<WagoFlowNode, 'controllerId' | 'resourceId'>[],
): WagoScadaPublication[] {
  const published = controllers.filter(isPublished);
  const byId = new Map(published.map((controller) => [controller.id, controller]));
  const drivenBy = new Map<number, Set<WagoControllerSummary>>();
  for (const node of nodes) {
    const controller = byId.get(node.controllerId);
    if (node.resourceId == null || !controller) continue;
    const set = drivenBy.get(node.resourceId) ?? new Set<WagoControllerSummary>();
    drivenBy.set(node.resourceId, set.add(controller));
  }
  return [
    ...published.map(controllerPublication),
    ...[...drivenBy].map(([resourceId, used]) => ({
      target: { resourceId },
      metrics: [CONTROLLER_ONLINE],
      values: { ControllerOnline: [...used].every((controller) => controller.connectivity === 'online') },
    })),
  ];
}
