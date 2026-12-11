// The Matter and Thread permissions (ATT-1003): the keys this plugin declares, and the minimum key(s) of every
// operation. Every route, the frontend page and the tests read the map below, so a route never names a key itself.
//
// Each operation lists the keys it requires; a user needs ALL of them. Only the resource page tile adds a host key.
// Operations without a route yet (Thread, OTA, development overrides) are listed so the tickets that add them
// (ATT-1012, ATT-1015) apply these keys instead of choosing new ones. Commissioning, sharing and removal from the
// fabric (ATT-1002) have their routes in ./commissioning/controller.
//
// Commands that flows execute are not listed: they stay under the normal flow authorization. Only
// direct commands from the admin UI or API need `matter.devices.command-direct`.
import { definePluginPermissions, type PermissionKey } from '@attraccess/plugins-backend-sdk';
import {
  MATTER_DEVICES_COMMAND_DIRECT,
  MATTER_DEVICES_COMMISSION,
  MATTER_DEVICES_MANAGE,
  MATTER_DEVICES_READ,
  THREAD_NETWORK_MANAGE,
  THREAD_NETWORK_READ,
} from './permission-keys';
import type { CommandConfirmation } from '../shared/profiles';

// D2: administrators and resource managers get every key on first registration; system-admin gets none.
const DEFAULT_ROLES = ['administrator', 'resource-manager'] as const;

export const MATTER_PERMISSIONS = definePluginPermissions({
  category: { en: 'Matter & Thread', de: 'Matter & Thread' },
  permissions: [
    {
      key: MATTER_DEVICES_READ,
      label: { en: 'View Matter devices', de: 'Matter-Geräte anzeigen' },
      description: {
        en: 'View the Matter connection status, the fabric, devices, endpoints, their state and history',
        de: 'Verbindungsstatus, Fabric, Geräte, Endpunkte, deren Zustand und Verlauf von Matter anzeigen',
      },
      defaultRoles: DEFAULT_ROLES,
    },
    {
      key: MATTER_DEVICES_MANAGE,
      label: { en: 'Manage Matter devices', de: 'Matter-Geräte verwalten' },
      description: {
        en: 'Change the sidecar connection, create the fabric and rename devices. Full control of the fabric; grant it together with "View Matter devices"',
        de: 'Sidecar-Verbindung ändern, Fabric anlegen und Geräte umbenennen. Volle Kontrolle über die Fabric; zusammen mit „Matter-Geräte anzeigen“ vergeben',
      },
      defaultRoles: DEFAULT_ROLES,
    },
    {
      key: MATTER_DEVICES_COMMISSION,
      label: { en: 'Commission Matter devices', de: 'Matter-Geräte in Betrieb nehmen' },
      description: {
        en: 'Add devices to the fabric, share them with other controllers and remove them from the fabric',
        de: 'Geräte zur Fabric hinzufügen, mit anderen Controllern teilen und aus der Fabric entfernen',
      },
      defaultRoles: DEFAULT_ROLES,
    },
    {
      key: MATTER_DEVICES_COMMAND_DIRECT,
      label: { en: 'Send direct Matter commands', de: 'Direkte Matter-Befehle senden' },
      description: {
        en: 'Send test commands to a device outside of flows; unlock, unbolt and power-on ask for confirmation',
        de: 'Testbefehle außerhalb von Flows an ein Gerät senden; Entriegeln, Riegel zurückziehen und Einschalten verlangen eine Bestätigung',
      },
      defaultRoles: DEFAULT_ROLES,
    },
    {
      key: THREAD_NETWORK_READ,
      label: { en: 'View Thread network', de: 'Thread-Netzwerk anzeigen' },
      description: {
        en: 'View the Thread network status and dataset metadata, without its secrets',
        de: 'Status und Dataset-Metadaten des Thread-Netzwerks anzeigen, ohne dessen Geheimnisse',
      },
      defaultRoles: DEFAULT_ROLES,
    },
    {
      key: THREAD_NETWORK_MANAGE,
      label: { en: 'Manage Thread network', de: 'Thread-Netzwerk verwalten' },
      description: {
        en: 'Set the Thread dataset, manage border routers and export the dataset secrets (session login only)',
        de: 'Thread-Dataset festlegen, Border-Router verwalten und die Dataset-Geheimnisse exportieren (nur mit Sitzungsanmeldung)',
      },
      defaultRoles: DEFAULT_ROLES,
    },
  ],
});

const KEYS = MATTER_PERMISSIONS.keys;
export const MATTER_READ = KEYS[MATTER_DEVICES_READ];
export const MATTER_MANAGE = KEYS[MATTER_DEVICES_MANAGE];
export const MATTER_COMMISSION = KEYS[MATTER_DEVICES_COMMISSION];
export const MATTER_COMMAND_DIRECT = KEYS[MATTER_DEVICES_COMMAND_DIRECT];
export const THREAD_READ = KEYS[THREAD_NETWORK_READ];
export const THREAD_MANAGE = KEYS[THREAD_NETWORK_MANAGE];
/** The host's key to edit a resource and its flows; Matter declares no key of its own for it. */
export const RESOURCES_UPDATE = 'resources.update' satisfies PermissionKey;
/** Host keys an operation may require next to the Matter keys. */
export const HOST_KEYS: readonly PermissionKey[] = [RESOURCES_UPDATE];

/** Operation → the keys it requires (all of them). Apply with `@Auth(...MATTER_OPERATIONS.x)`. */
export const MATTER_OPERATIONS = {
  // Existing routes: status views (D4).
  connectionStatus: [MATTER_READ],
  fabricStatus: [MATTER_READ],
  nodeList: [MATTER_READ],
  deviceOverview: [MATTER_READ],
  nodeGet: [MATTER_READ],
  endpointState: [MATTER_READ],
  /** The standard profile catalogue (ATT-1009): metadata only. */
  profileCatalogue: [MATTER_READ],
  /** A node's health and its history (ATT-1004). */
  nodeHealth: [MATTER_READ],
  nodeHistory: [MATTER_READ],
  /**
   * The devices a resource's flows use, for the resource page tile (ATT-1556): the host's `resources.update` (it names
   * the resource's flows) together with read, as its fix links open the device pages.
   */
  resourceDevices: [RESOURCES_UPDATE, MATTER_READ],

  // Settings, fabric creation and names (D4).
  /** The settings form (URL and CA). The credential is never returned. */
  connectionSettings: [MATTER_MANAGE],
  connectionSave: [MATTER_MANAGE],
  connectionRemove: [MATTER_MANAGE],
  /** "Retry now": reconnect to the sidecar at once with the saved settings (ATT-997). */
  connectionReconnect: [MATTER_MANAGE],
  fabricCreate: [MATTER_MANAGE],
  /** Writes the NodeLabel of a device or bridged part. */
  nodeLabel: [MATTER_MANAGE],

  // Commissioning (ATT-1002): start, cancel and name a session; read it; share and remove a node.
  /** Start, cancel and finish (name) a commissioning session. */
  commissioningStart: [MATTER_COMMISSION],
  commissioningStatus: [MATTER_COMMISSION],
  /** Whether a fabric exists to commission into (ATT-1464): a state only, no fabric identifiers or secrets. */
  commissioningReadiness: [MATTER_COMMISSION],
  /** Opens (and closes) a commissioning window so another controller can join. */
  commissioningShare: [MATTER_COMMISSION],
  /** Normal and forced removal from the fabric through the sidecar. */
  commissioningRemoveFromFabric: [MATTER_COMMISSION],
  attestationOverride: [MATTER_COMMISSION, MATTER_MANAGE],
  /**
   * Bluetooth commissioning (ATT-1008): the readers open for plugins, a reader scan, and the browser relay of the
   * caller's own session (ready, heartbeat, GATT answers and its live topic).
   */
  commissioningBluetooth: [MATTER_COMMISSION],

  // Direct commands (ATT-1011). See REQUIRES_CONFIRMATION.
  directCommand: [MATTER_COMMAND_DIRECT],
  /** The outcome of a command, and a safe read of an endpoint's values (non-physical). */
  commandStatus: [MATTER_READ],
  endpointRead: [MATTER_READ],

  // Future: OTA (ATT-1015).
  otaStatus: [MATTER_READ],
  otaApprove: [MATTER_MANAGE],
  otaApply: [MATTER_MANAGE],

  // Future: Thread and border routers (ATT-1012).
  /** Status and non-secret dataset metadata. */
  threadStatus: [THREAD_READ],
  threadDatasetSet: [THREAD_MANAGE],
  threadOtbrManage: [THREAD_MANAGE],
  /** Returns the network key. Session only: use `@SessionAuth`, see SESSION_ONLY_OPERATIONS. */
  threadDatasetExport: [THREAD_MANAGE],

  // Future: development overrides.
  developmentOverrides: [MATTER_MANAGE],

  // Future: live topics (authorize on subscribe and on every lease renewal).
  liveDeviceInventory: [MATTER_READ],
  liveDeviceState: [MATTER_READ],
  /** A node's health and history changed (ATT-1004). */
  liveDeviceHealth: [MATTER_READ],
  liveThread: [THREAD_READ],
  /** The GATT requests of the caller's own Bluetooth relay (ATT-1008). */
  liveBluetoothRelay: [MATTER_COMMISSION],
} as const satisfies Record<string, readonly PermissionKey[]>;

export type MatterOperation = keyof typeof MATTER_OPERATIONS;

/** Operations a scoped API token must never perform; guard them with `@SessionAuth` (D9). */
export const SESSION_ONLY_OPERATIONS: readonly MatterOperation[] = ['threadDatasetExport'];

/**
 * Direct commands that need an explicit confirmation before they are sent: unlocking or unbolting a door lock and
 * switching power on. A catalogue command names which one it is (`CommandDefinition.confirmation`); the API refuses it
 * without `confirm: true`.
 */
export const REQUIRES_CONFIRMATION = ['unlock', 'unbolt', 'power-on'] as const satisfies readonly CommandConfirmation[];

export type ConfirmedDirectCommand = (typeof REQUIRES_CONFIRMATION)[number];
