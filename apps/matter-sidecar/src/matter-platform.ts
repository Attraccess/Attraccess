import type {
  CommissioningProgressPayload,
  DeviceEventPayload,
  DeviceStatePayload,
  NodeHealth,
} from '@attraccess/matter-contract';
import type { SidecarConfig } from './config';
import { toleratedFindings } from './commissioning/attestation-policy';
import type { CommissioningService, CommissioningTuning } from './commissioning/service';
import type { CarrierAttachTarget } from './ble/carrier-channel';
import { FabricManager, type FabricManagerOptions, type FabricStatus } from './fabric/manager';
import type { MatterStorageBackend } from './storage/backend';
import type { Logger } from './logger';
import type { SubscriptionMonitor } from './subscriptions/monitor';
import { loadedMatterJsVersion } from './version';

export type MatterPlatform = {
  version: string;
  /** The Matter fabric on the attached storage. Absent for stand-ins that simulate Matter features. */
  fabric?: FabricManager;
  /** Commissioning of IP-reachable devices. Present together with `fabric`. */
  commissioning?: CommissioningService;
  /** Where the BLE channel attaches the carriers of Bluetooth commissioning. Present together with `fabric`. */
  bluetooth?: CarrierAttachTarget;
  /** The managed subscriptions of the controller. Present together with `fabric`. */
  subscriptions?: SubscriptionMonitor;
  /** Takes over the plugin's storage and resumes Matter. Present together with `fabric`. */
  attach?(backend: MatterStorageBackend): Promise<FabricStatus>;
  /** Pauses Matter and drops the storage; with a backend, only that attachment. Present together with `fabric`. */
  detach?(backend?: MatterStorageBackend): Promise<void>;
  /** Releases matter.js resources. Idempotent. */
  close(): Promise<void>;
};

/** Timings and seams tests may override. The shipped sidecar uses the defaults. */
export type FabricTuning = Pick<FabricManagerOptions, 'createController' | 'now'> & {
  /** How often the sidecar judges silence again. */
  healthSweepMs?: number;
  commissioning?: CommissioningTuning & {
    /** Trusts the matter.js test PAAs (and never reaches the DCL) so the virtual test device passes strict attestation. */
    trustTestPaa?: boolean;
  };
};

export type PlatformContext = {
  config: SidecarConfig;
  logger: Logger;
  /** Publishes `fabric.changed` on the event stream. */
  onFabricChanged: ConstructorParameters<typeof FabricManager>[0]['onFabricChanged'];
  /** Publishes `commissioning.progress` on the event stream. */
  onCommissioningProgress?: (payload: CommissioningProgressPayload) => void;
  /** Publishes what the managed subscriptions report: attribute values, device events and subscription health. */
  onDeviceState?: (payload: DeviceStatePayload) => void;
  onDeviceEvent?: (payload: DeviceEventPayload) => void;
  onSubscriptionReport?: (payload: NodeHealth) => void;
};

/**
 * Loads matter.js. Loading opens no Matter ports and keeps nothing on disk: the controller (UDP, mDNS) starts only once
 * the plugin attached storage that holds a fabric; the sidecar never creates one by itself.
 */
export async function loadMatterPlatform(
  context: PlatformContext,
  { commissioning: commissioningTuning, healthSweepMs, ...tuning }: FabricTuning = {},
): Promise<MatterPlatform> {
  require('@matter/main');
  const version = loadedMatterJsVersion();
  // Loaded here, not at the top, so importing this module opens no matter.js (see the note below).
  const { RemoteBle } = require('./ble/remote-ble') as typeof import('./ble/remote-ble');
  const { BluetoothCarriers } = require('./commissioning/bluetooth') as typeof import('./commissioning/bluetooth');
  const ble = new RemoteBle();
  const bluetooth = new BluetoothCarriers(ble);
  const fabric = new FabricManager({
    matterPort: context.config.matterPort,
    logger: context.logger,
    onFabricChanged: context.onFabricChanged,
    ble,
    ...tuning,
  });
  // Loaded here, not at the top, so importing this module opens no matter.js (see the note below).
  const { SubscriptionMonitor: Monitor } =
    require('./subscriptions/monitor') as typeof import('./subscriptions/monitor');
  const { readFaults, recordFault } = require('./storage/records') as typeof import('./storage/records');
  const subscriptions = new Monitor({
    fabricId: () => fabric.fabricId,
    logger: context.logger,
    sweepMs: healthSweepMs,
    persistFault: async (nodeId, fault) => recordFault(fabric.backend, nodeId, fault),
    publish: {
      state: (payload) => context.onDeviceState?.(payload),
      event: (payload) => context.onDeviceEvent?.(payload),
      health: (payload) => context.onSubscriptionReport?.(payload),
    },
  });
  // Registered before any attach, which may resume the controller: the monitor must see the first reports.
  fabric.onController((node) => subscriptions.observe(node));
  // Loaded here, not at the top, so importing this module opens no matter.js (see the note above).
  const { AttestationTrust } = require('./commissioning/trust') as typeof import('./commissioning/trust');
  const { CommissioningService: Service } =
    require('./commissioning/service') as typeof import('./commissioning/service');
  const trust = new AttestationTrust({
    refresh: context.config.dclRefresh,
    logger: context.logger,
    trustTestPaa: commissioningTuning?.trustTestPaa,
  });
  const commissioning = new Service({
    manager: fabric,
    trust,
    logger: context.logger,
    allowAttestationOverride: context.config.allowAttestationOverride,
    publish: (payload) => context.onCommissioningProgress?.(payload),
    bluetooth,
    // Production passes no tuning and so tolerates no finding.
    tuning: { ...commissioningTuning, tolerateFindings: toleratedFindings(commissioningTuning) },
  });
  // A commissioning holds the fabric gate for minutes: pausing Matter ends it first.
  fabric.onDetach(() => commissioning.interrupt());
  return {
    version,
    fabric,
    commissioning,
    bluetooth,
    subscriptions,
    attach: async (backend) => {
      const status = await fabric.attach(backend);
      subscriptions.restoreFaults(await readFaults(backend));
      fabric.announce();
      return status;
    },
    detach: (backend) => fabric.detach(backend),
    close: async () => {
      // Abort it first so the fabric close does not wait it out.
      await commissioning.close();
      await fabric.close();
      await trust.close();
    },
  };
}
