import { ResourceFlowNodeType } from '@attraccess/application-models';
import type { UnitOfWork } from '../../../database/unit-of-work';
import type { FlowBillingItemStore } from '../flow-billing-item-store.port';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import type { ResourceUsageService } from '../../usage/sessions/resource-usage.service';
import { ResourceHealthService } from '../../health/resource-health.service';
import { ResourceFlowVariablesService } from '../variables/resource-flow-variables.service';
import { ResourceOperatingIntervalService } from '../../operating-intervals/resource-operating-interval.service';
import { CompanionGatewayService } from '../../../companion/companion-gateway.service';
import type { DeviceNodesService } from '../../../devices/flow/device-nodes.service';
import type { ResourceMeteringService } from '../../metering/resource-metering.service';
import {
  ActivityTrackExecutor,
  BillingSetAdditionalItemsExecutor,
  CompanionLockPcExecutor,
  CompanionUnlockPcExecutor,
  DeviceControlExecutor,
  DeviceReadStateExecutor,
  DeviceWaitExecutor,
  EndUsageSessionExecutor,
  ErrorExecutor,
  GetVariablesExecutor,
  HealthHeartbeatExecutor,
  HealthSetExecutor,
  HttpSendRequestExecutor,
  IfExecutor,
  LinkOutExecutor,
  MqttSendMessageExecutor,
  MqttWaitForMessageExecutor,
  OperatingTransitionExecutor,
  MeteringReadyExecutor,
  MeteringReportExecutor,
  NodeExecutor,
  PassthroughExecutor,
  SetPayloadExecutor,
  SetVariablesExecutor,
  WaitExecutor,
} from '../node-executors';

interface ExecutorDependencies {
  resourceActivity: Map<number, Date>;
  heartbeatLastSeen: Map<string, Date>;
  resourceHealthService: ResourceHealthService;
  mqttClientService: MqttClientService;
  operatingIntervals: ResourceOperatingIntervalService;
  eventEmitter: EventEmitter2;
  variablesService: ResourceFlowVariablesService;
  companionGatewayService: CompanionGatewayService;
  devices: Pick<DeviceNodesService, 'reads' | 'waits' | 'controls'>;
}

/** Nodes that call back into usage. */
export type UsageNodeType =
  | ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS
  | ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION;

/** Nodes that call back into metering. */
export type MeteringNodeType = ResourceFlowNodeType.OUTPUT_METERING_REPORT;

/**
 * Nodes that call back into usage or metering. Those modules depend on flows, so their executors are attached by
 * `ResourceUsageFlowsBridge` and `ResourceMeteringFlowsBridge` instead of being built here.
 */
export type AttachedNodeType = UsageNodeType | MeteringNodeType;

/** Core-node registry except the attached nodes; each strategy receives only the collaborators it needs. */
export function buildNodeExecutorRegistry(
  dependencies: ExecutorDependencies,
): Omit<Record<ResourceFlowNodeType, NodeExecutor>, AttachedNodeType> {
  const passthrough = new PassthroughExecutor();

  return {
    [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_TAKEOVER]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLOCKED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_LOCKED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLATCHED]: passthrough,
    [ResourceFlowNodeType.INPUT_BUTTON]: passthrough,
    [ResourceFlowNodeType.INPUT_MQTT_MESSAGE_RECEIVED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY]: passthrough,
    [ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED]: passthrough,
    [ResourceFlowNodeType.INPUT_DEVICE_EVENT]: passthrough,
    [ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED]: passthrough,
    [ResourceFlowNodeType.INPUT_VARIABLE_CHANGED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_HEALTH_CHANGED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_CREATED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_FINISHED]: passthrough,
    [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_REQUEST_CREATED]: passthrough,

    [ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE]: new DeviceReadStateExecutor(dependencies.devices.reads),
    [ResourceFlowNodeType.PROCESSING_DEVICE_WAIT]: new DeviceWaitExecutor(dependencies.devices.waits),
    [ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL]: new DeviceControlExecutor(dependencies.devices.controls),
    [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT]: new HealthHeartbeatExecutor(
      dependencies.resourceHealthService,
      dependencies.heartbeatLastSeen,
    ),
    [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET]: new HealthSetExecutor(dependencies.resourceHealthService),
    [ResourceFlowNodeType.OUTPUT_HTTP_SEND_REQUEST]: new HttpSendRequestExecutor(),
    [ResourceFlowNodeType.OUTPUT_MQTT_SEND_MESSAGE]: new MqttSendMessageExecutor(
      dependencies.mqttClientService,
      dependencies.eventEmitter,
    ),
    [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_TRACK_ACTIVITY]: new ActivityTrackExecutor(
      dependencies.resourceActivity,
    ),
    [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_OPERATING]: new OperatingTransitionExecutor(
      dependencies.operatingIntervals,
      'operating',
    ),
    [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_IDLE]: new OperatingTransitionExecutor(
      dependencies.operatingIntervals,
      'idle',
    ),

    [ResourceFlowNodeType.PROCESSING_WAIT]: new WaitExecutor(),
    [ResourceFlowNodeType.PROCESSING_IF]: new IfExecutor(),
    [ResourceFlowNodeType.PROCESSING_SET_PAYLOAD]: new SetPayloadExecutor(),
    [ResourceFlowNodeType.PROCESSING_MQTT_WAIT_FOR_MESSAGE]: new MqttWaitForMessageExecutor(
      dependencies.mqttClientService,
      dependencies.eventEmitter,
    ),
    [ResourceFlowNodeType.PROCESSING_ERROR]: new ErrorExecutor(),
    [ResourceFlowNodeType.PROCESSING_SET_VARIABLES]: new SetVariablesExecutor(dependencies.variablesService),
    [ResourceFlowNodeType.PROCESSING_GET_VARIABLES]: new GetVariablesExecutor(dependencies.variablesService),
    [ResourceFlowNodeType.LINK_IN]: passthrough,
    [ResourceFlowNodeType.LINK_OUT]: new LinkOutExecutor(),

    [ResourceFlowNodeType.OUTPUT_COMPANION_LOCK_PC]: new CompanionLockPcExecutor(dependencies.companionGatewayService),
    [ResourceFlowNodeType.OUTPUT_COMPANION_UNLOCK_PC]: new CompanionUnlockPcExecutor(
      dependencies.companionGatewayService,
    ),
    [ResourceFlowNodeType.INPUT_COMPANION_IDLE]: passthrough,
    [ResourceFlowNodeType.INPUT_COMPANION_ACTIVE]: passthrough,
    [ResourceFlowNodeType.INPUT_COMPANION_FOREGROUND_APP_CHANGED]: passthrough,
    [ResourceFlowNodeType.INPUT_COMPANION_USB_DEVICE_CONNECTED]: passthrough,
    [ResourceFlowNodeType.INPUT_COMPANION_USB_DEVICE_DISCONNECTED]: passthrough,

    [ResourceFlowNodeType.INPUT_METERING_START]: passthrough,
    [ResourceFlowNodeType.INPUT_METERING_COLLECT]: passthrough,
    [ResourceFlowNodeType.OUTPUT_METERING_READY]: new MeteringReadyExecutor(),
  };
}

export function usageNodeExecutors(
  resourceUsageService: ResourceUsageService,
  billingItems: FlowBillingItemStore,
  unitOfWork: UnitOfWork,
): Pick<Record<ResourceFlowNodeType, NodeExecutor>, UsageNodeType> {
  return {
    [ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS]: new BillingSetAdditionalItemsExecutor(
      resourceUsageService,
      billingItems,
      unitOfWork,
    ),
    [ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION]: new EndUsageSessionExecutor(resourceUsageService),
  };
}

export function meteringNodeExecutors(
  metering: ResourceMeteringService,
): Pick<Record<ResourceFlowNodeType, NodeExecutor>, MeteringNodeType> {
  return { [ResourceFlowNodeType.OUTPUT_METERING_REPORT]: new MeteringReportExecutor(metering) };
}
