// Offers the devices of the fabric to Attraccess: flows, the Devices page and the resource page use them from there.
import type {
  DeviceActionRequest,
  DeviceDescription,
  DeviceObserver,
  DeviceProvider,
  DeviceProviderRegistration,
  DeviceReadRequest,
  DeviceText,
  PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { MAX_NODE_LABEL_BYTES, type NodeStateSnapshot } from '@attraccess/matter-contract';
import { BadRequestException, Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MatterNodeRemovalService } from '../commissioning/removal.service';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterChangeBus } from '../devices/change-bus';
import { MatterLabelService } from '../devices/label.service';
import { labelSchema } from '../devices/schemas';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import {
  MATTER_DEVICES_COMMAND_DIRECT,
  MATTER_DEVICES_COMMISSION,
  MATTER_DEVICES_MANAGE,
  MATTER_DEVICES_READ,
} from '../permission-keys';
import { MatterDeviceControlService } from './control.service';
import { describeDevice } from './describe-device';
import { DeviceModel, emptySnapshot } from './device-model';
import { MatterDeviceWatchService } from './device-watch.service';
import { hasLeft, isNodeId } from './node-facts';
import { observeDevice } from './observation';
import { MatterReadinessService, type Interruption } from './readiness.service';
import { MatterStateReadService } from './state-read.service';

const PAUSED: DeviceText = {
  en: 'Matter is paused: the sidecar has no storage attached.',
  de: 'Matter pausiert: Der Sidecar hat keinen Speicher angebunden.',
};
const NOT_READY: Record<Interruption, DeviceText> = {
  sidecar_disconnected: {
    en: 'The Matter sidecar is not connected.',
    de: 'Der Matter-Sidecar ist nicht verbunden.',
  },
  storage_detached: PAUSED,
  reports_lost: PAUSED,
  insecure_transport: {
    en: 'The connection to the Matter sidecar is not encrypted, so Matter does not run.',
    de: 'Die Verbindung zum Matter-Sidecar ist nicht verschlüsselt, daher läuft Matter nicht.',
  },
  other_instance: {
    en: 'Another Attraccess instance runs Matter.',
    de: 'Eine andere Attraccess-Instanz betreibt Matter.',
  },
};

/** The only way a name from the device page fails `labelSchema`. */
const NAME_TOO_LONG: DeviceText = {
  en: `The name is too long for the device: at most ${MAX_NODE_LABEL_BYTES} bytes (umlauts and other non-ASCII letters count as two or more).`,
  de: `Der Name ist zu lang für das Gerät: höchstens ${MAX_NODE_LABEL_BYTES} Bytes (Umlaute und andere Sonderzeichen zählen als zwei oder mehr Bytes).`,
};

@Injectable()
export class MatterDeviceProviderService implements DeviceProvider, OnModuleInit, OnModuleDestroy {
  readonly name = 'Matter';
  /** The permissions of the plugin's own endpoints for the same things: the device page must not be a way around them. */
  readonly permissions = {
    remove: [MATTER_DEVICES_COMMISSION],
    rename: [MATTER_DEVICES_MANAGE],
    // A test action is a direct command; Read now asks the device like the plugin's endpoint read does.
    execute: [MATTER_DEVICES_COMMAND_DIRECT],
    read: [MATTER_DEVICES_READ],
  } as const;
  private registration: DeviceProviderRegistration | undefined;
  private readonly stops: (() => void)[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node' | 'liveNodes'>,
    @Inject(MatterEndpointStateService) private readonly states: Pick<MatterEndpointStateService, 'snapshot' | 'view'>,
    @Inject(MatterReadinessService) private readonly readiness: MatterReadinessService,
    @Inject(MatterDeviceWatchService) private readonly watch: MatterDeviceWatchService,
    @Inject(MatterStateReadService) private readonly stateReads: MatterStateReadService,
    @Inject(MatterDeviceControlService) private readonly control: MatterDeviceControlService,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
    @Inject(MatterNodeRemovalService) private readonly removal: Pick<MatterNodeRemovalService, 'remove'>,
    @Inject(MatterLabelService) private readonly labels: Pick<MatterLabelService, 'write'>,
  ) {}

  onModuleInit(): void {
    const registration = this.context.devices.register(this);
    this.registration = registration;
    const tell = () => {
      const { interruption } = this.readiness;
      if (interruption) registration.setReady(false, NOT_READY[interruption]);
      else registration.setReady(true);
    };
    const changes = this.bus.changes.subscribe(({ kind }) => {
      if (kind === 'inventory') registration.changed();
    });
    this.stops.push(this.readiness.onInterruption(tell), this.readiness.onReady(tell), () => changes.unsubscribe());
    tell();
  }

  onModuleDestroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.registration?.unregister();
    this.registration = undefined;
  }

  async list(): Promise<DeviceDescription[]> {
    try {
      const [nodes, snapshots] = await Promise.all([this.reads.liveNodes(), this.snapshots()]);
      return nodes.map((live) => this.describeNode(live, snapshots.get(live.node.nodeId)));
    } catch (error) {
      if (hasLeft(error)) return [];
      throw error;
    }
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    if (!isNodeId(deviceId)) return null;
    try {
      const live = await this.reads.node(deviceId);
      return this.describeNode(live, await this.states.snapshot(live).catch(() => undefined));
    } catch (error) {
      if (hasLeft(error)) return null;
      throw error;
    }
  }

  observe(deviceId: string, observer: DeviceObserver) {
    const { seconds } = this.control;
    return observeDevice(this.watch, deviceId, observer, {
      seconds,
      isDeparting: (nodeId) => this.bus.isDeparting(nodeId),
    });
  }

  read(request: DeviceReadRequest) {
    return this.stateReads.read(request);
  }

  execute(request: DeviceActionRequest) {
    return this.control.execute(request);
  }

  remove(deviceId: string): Promise<void> {
    // Normal removal only (the device is asked to leave the fabric); the host audits who deleted it.
    return this.removal.remove(deviceId, { mode: 'normal', confirm: true }, null).then(() => undefined);
  }

  async rename(deviceId: string, name: string): Promise<void> {
    // The same check as the plugin's own endpoint: trimmed, and short enough for the device. Nothing is written otherwise.
    const parsed = labelSchema.safeParse({ endpointId: 0, label: name });
    if (!parsed.success) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: parsed.error.issues.map(({ message }) => `name: ${message}`),
        text: NAME_TOO_LONG,
      });
    }
    // The device's own name (NodeLabel of its first part); the host audits who renamed it.
    await this.labels.write(deviceId, parsed.data, null);
  }

  /** The values of every device; none while nobody can say. They only narrow what the devices offer. */
  private async snapshots(): Promise<Map<string, NodeStateSnapshot>> {
    try {
      const { nodes } = await this.connectionService.connection.request('nodes.state.list');
      return new Map(nodes.map((snapshot) => [snapshot.nodeId, snapshot]));
    } catch {
      return new Map();
    }
  }

  private describeNode(live: LiveNode, snapshot: NodeStateSnapshot = emptySnapshot(live)): DeviceDescription {
    return describeDevice(new DeviceModel(this.states, live, snapshot, snapshot.takenAt), this.control.seconds);
  }
}
