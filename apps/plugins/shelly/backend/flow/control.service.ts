// The `plugin.shelly.control` flow node (ATT-1556): one action on one component of one registered Shelly, sent over HTTP
// with the device's stored admin password. It runs as the system (the flow's author was authorized when saving it) and
// never repeats an action: not on a failure, a timeout or a retry of the run, since a toggle is not idempotent.
import type {
  PluginFlowFailureBehavior,
  PluginFlowFailureKind,
  PluginFlowNodeValidationError,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellyHttpClient, ShellyHttpStatusError, ShellyNetworkError } from '../communication/http-client';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { AdminPasswordUnavailableException } from '../devices/device-errors';
import { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { ShellyControlError } from './errors';
import { CONTROL_KINDS, type ShellyControlKind } from './kinds';
import { editorSchema, previewRows } from './schema';
import { FAILURE_BEHAVIORS, failureBehaviorOf, parseSelection, type ControlConfig } from './selection';

type ReadyDevice = ShellyDevice & { generation: number };

/** The editor's status read: short, so an offline device does not hold up the node's form. */
export const EDITOR_STATUS_TIMEOUT_MS = 3000;

/** The node's selection once every part is there. */
interface CompleteSelection {
  deviceId: number;
  kind: ShellyControlKind;
  componentId: number;
  action: string;
}

function completeSelection(config: ControlConfig): CompleteSelection {
  const { deviceId, kind, componentId, action } = parseSelection(config);
  if (deviceId === null || !kind || componentId === null || !action) {
    throw new ShellyControlError('not-configured', 'The Shelly control node is not configured.');
  }
  return { deviceId, kind, componentId, action };
}

/** A failure of the device call, as the node reports it. */
function controlFailure(error: unknown): ShellyControlError | null {
  if (error instanceof ShellyControlError) return error;
  if (error instanceof ShellyNetworkError) {
    return new ShellyControlError(error.timedOut ? 'timeout' : 'unreachable', error.message);
  }
  if (error instanceof AdminPasswordUnavailableException) {
    const reason = error.problem === 'missing' ? 'password-missing' : 'password-rejected';
    return new ShellyControlError(reason, error.message);
  }
  return null;
}

@Injectable()
export class ShellyFlowControlService {
  constructor(
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellyHttpClient) private readonly http: ShellyHttpClient,
    @Inject(ShellyDeviceApiService) private readonly deviceApi: ShellyDeviceApiService,
  ) {}

  /** The ids of a kind's components the device has now; null when it cannot be read. */
  async componentIds(device: ShellyDevice, kind: ShellyControlKind, timeoutMs?: number): Promise<number[] | null> {
    if (device.generation === null) return null;
    try {
      const status = await this.credentials.callDevice(device as ReadyDevice, (target) =>
        this.deviceApi.getStatus(target, { timeoutMs }),
      );
      return kind.componentIds(device.generation, status);
    } catch {
      return null;
    }
  }

  async schema(config: ControlConfig, purpose: 'editor' | 'preview' | undefined): Promise<Record<string, unknown>> {
    const selection = parseSelection(config);
    if (purpose === 'preview') {
      const device = selection.deviceId === null ? null : await this.registry.findById(selection.deviceId);
      const name = device?.name ?? (selection.deviceId === null ? null : `#${selection.deviceId}`);
      return { dynamic: true, type: 'object', properties: {}, preview: previewRows(name, selection) };
    }
    const devices = await this.registry.list();
    const device = devices.find((candidate) => candidate.id === selection.deviceId);
    // A lone kind is the editor's default before anything is saved.
    const kind = selection.kind ?? (CONTROL_KINDS.length === 1 ? CONTROL_KINDS[0] : null);
    const componentIds = device && kind ? await this.componentIds(device, kind, EDITOR_STATUS_TIMEOUT_MS) : null;
    return editorSchema({
      devices: devices.map(({ id, name, model }) => ({ id, name, model })),
      selection,
      componentIds,
      deviceDeleted: selection.deviceId !== null && !device,
    });
  }

  /**
   * A node without a device, component or action is invalid, and so is one whose device is not in the registry. The
   * component is not checked against the device: it may be offline while the flow is saved; the run reports it.
   */
  async validateConfig(config: ControlConfig): Promise<PluginFlowNodeValidationError[]> {
    const selection = parseSelection(config);
    const errors: PluginFlowNodeValidationError[] = [];
    if (selection.deviceId === null) errors.push({ field: 'deviceId', message: 'Select a Shelly device.' });
    if (!selection.kind || selection.componentId === null) {
      errors.push({ field: 'component', message: 'Select an output of the device.' });
    }
    if (!selection.action) errors.push({ field: 'action', message: 'Select an action.' });
    if (
      config.failureBehavior !== undefined &&
      !FAILURE_BEHAVIORS.includes(config.failureBehavior as PluginFlowFailureBehavior)
    ) {
      errors.push({ field: 'failureBehavior', message: 'Select what happens on a failure.' });
    }
    if (selection.deviceId !== null && !(await this.registry.findById(selection.deviceId))) {
      errors.push({ field: 'deviceId', message: 'The Shelly device no longer exists.' });
    }
    return errors;
  }

  failureBehavior(config: ControlConfig): PluginFlowFailureBehavior {
    return failureBehaviorOf(config);
  }

  failureKind(error: unknown): PluginFlowFailureKind {
    return error instanceof ShellyControlError ? error.failureKind : 'node-failure';
  }

  private async requireDevice(deviceId: number): Promise<ReadyDevice> {
    const device = await this.registry.findById(deviceId);
    if (!device) {
      throw new ShellyControlError('device-deleted', `Shelly device ${deviceId} no longer exists in the registry.`);
    }
    if (device.generation === null) {
      throw new ShellyControlError(
        'generation-unknown',
        `The generation of Shelly device "${device.name}" is unknown. Probe it again on the Shelly page.`,
      );
    }
    return device as ReadyDevice;
  }

  /** An HTTP error from the call: a missing component when the device's status no longer lists it. */
  private async explainStatusError(
    device: ReadyDevice,
    selection: CompleteSelection,
    error: ShellyHttpStatusError,
  ): Promise<ShellyControlError> {
    const ids = await this.componentIds(device, selection.kind);
    if (ids !== null && !ids.includes(selection.componentId)) {
      const name = selection.kind.componentLabel(selection.componentId).en;
      return new ShellyControlError('no-such-component', `Shelly device "${device.name}" has no ${name}.`);
    }
    return new ShellyControlError('device-error', error.message);
  }

  async execute(node: { id: string; data: Record<string, unknown> }, input: object) {
    const selection = completeSelection(node.data);
    const device = await this.requireDevice(selection.deviceId);
    const { kind, componentId, action } = selection;
    try {
      const state = await this.credentials.callDevice(device, (target) =>
        kind.run(this.http, target, componentId, action),
      );
      return {
        payload: {
          ...input,
          shelly: { deviceId: device.id, component: { kind: kind.kind, id: componentId }, action, ...state },
        },
        outputHandle: 'output',
      };
    } catch (error) {
      if (error instanceof ShellyHttpStatusError) throw await this.explainStatusError(device, selection, error);
      throw controlFailure(error) ?? error;
    }
  }
}
