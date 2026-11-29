import type { PluginResourceModel, PluginUserModel } from '@attraccess/application-models';
import { ResourceHealthStatus } from '@attraccess/application-models';

export enum SystemEvent {
  RESOURCE_USAGE_STARTED = 'RESOURCE_USAGE_STARTED',
  RESOURCE_USAGE_ENDED = 'RESOURCE_USAGE_ENDED',
  /** A maintenance window was created, updated or finished. See {@link MaintenanceChangedPayload}. */
  MAINTENANCE_CHANGED = 'MAINTENANCE_CHANGED',
  /** A resource health entry changed status. See {@link ResourceHealthChangedPayload}. */
  RESOURCE_HEALTH_CHANGED = 'RESOURCE_HEALTH_CHANGED',
  /** A user started a session on an idle resource (not a takeover). */
  RESOURCE_USAGE_SESSION_STARTED = 'RESOURCE_USAGE_SESSION_STARTED',
  /** A user took over a running session. Fires for the NEW user. */
  RESOURCE_USAGE_SESSION_TAKEN_OVER = 'RESOURCE_USAGE_SESSION_TAKEN_OVER',
  /** A session ended, either explicitly or because it was taken over. */
  RESOURCE_USAGE_SESSION_ENDED = 'RESOURCE_USAGE_SESSION_ENDED',
  /**
   * The effective session limit of a resource changed (`maxParallelSessions`, or a type change that changes the
   * limit). Fires after commit. See {@link ResourceSessionLimitChangedPayload}.
   */
  RESOURCE_SESSION_LIMIT_CHANGED = 'RESOURCE_SESSION_LIMIT_CHANGED',
}

/** Emitted after the effective session limit of a resource changed (committed to the database). */
export interface ResourceSessionLimitChangedPayload {
  resourceId: number;
  /** Effective limit before the change (1 for doors and other non-machine types). */
  previousLimit: number;
  /** Effective limit after the change. */
  newLimit: number;
  /** The user who made the change, or null when the change was not made by a user. */
  actorUserId: number | null;
}

/** Emitted after a maintenance window was created, updated or finished (committed to the database). */
export interface MaintenanceChangedPayload {
  resourceId: number;
  maintenanceId: number;
  /**
   * Core currently emits only `created` and `finished`; maintenance windows have no edit path yet.
   * `updated` is reserved for forward compatibility, so handle it like `created` (re-read the window).
   */
  action: 'created' | 'updated' | 'finished';
  startTime: Date;
  /** Null while the maintenance is open-ended (no end set, not finished). */
  endTime: Date | null;
}

/** Emitted after a resource health entry changed status. Only real status transitions fire. */
export interface ResourceHealthChangedPayload {
  resourceId: number;
  status: ResourceHealthStatus;
  previousStatus: ResourceHealthStatus | null;
  reason: string | null;
  /** Identifier of the health entry (resources can carry several independent entries). */
  identifier: string;
}

export interface ResourceUsageSessionStartedPayload {
  resourceId: number;
  usageId: number;
  userId: number;
  startTime: Date;
  /** Set when the session was started under supervision. */
  supervisorUserId: number | null;
}

export interface ResourceUsageSessionTakenOverPayload {
  resourceId: number;
  /** The new session. */
  usageId: number;
  /** The user who took over (the new session owner). */
  userId: number;
  startTime: Date;
  previousUsageId: number;
  previousUserId: number;
}

export interface ResourceUsageSessionEndedPayload {
  resourceId: number;
  usageId: number;
  userId: number;
  startTime: Date;
  endTime: Date | null;
  /** 'taken_over' when the session ended because another user took it over. */
  reason: 'ended' | 'taken_over';
}

export type SystemEventPayload = {
  [SystemEvent.RESOURCE_USAGE_STARTED]: { resource: PluginResourceModel; user: PluginUserModel };
  [SystemEvent.RESOURCE_USAGE_ENDED]: { resource: PluginResourceModel; user: PluginUserModel };
  [SystemEvent.MAINTENANCE_CHANGED]: MaintenanceChangedPayload;
  [SystemEvent.RESOURCE_HEALTH_CHANGED]: ResourceHealthChangedPayload;
  [SystemEvent.RESOURCE_USAGE_SESSION_STARTED]: ResourceUsageSessionStartedPayload;
  [SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER]: ResourceUsageSessionTakenOverPayload;
  [SystemEvent.RESOURCE_USAGE_SESSION_ENDED]: ResourceUsageSessionEndedPayload;
  [SystemEvent.RESOURCE_SESSION_LIMIT_CHANGED]: ResourceSessionLimitChangedPayload;
};

export type SystemEventResponse = {
  [E in SystemEvent]: null;
};

/**
 * Typed handler a plugin registers for a given SystemEvent. It receives the
 * event's payload and may return the matching response (sync or async). Thrown
 * errors are isolated by the host and never propagate into the core flow.
 */
export type SystemEventHandler<E extends SystemEvent> = (
  payload: SystemEventPayload[E],
) => SystemEventResponse[E] | void | Promise<SystemEventResponse[E] | void>;

/**
 * Handle returned by PluginContext.onEvent. Calling off() detaches the handler
 * from the shared bus. Detaching twice is a no-op.
 */
export interface SystemEventSubscription {
  off(): void;
}

/**
 * Discrete host capabilities a plugin may request in its manifest. A plugin can
 * only use a capability whose permission it declared; the sandbox throws on any
 * undeclared access. Each value gates exactly one seam of the PluginContext.
 */
export enum PluginPermission {
  /** Read user data through `hostData.users`. */
  READ_USERS = 'READ_USERS',
  /** Read resources through `hostData.resources` and `resourceAccess`. */
  ACCESS_RESOURCES = 'ACCESS_RESOURCES',
  /** Read application settings through `hostData.settings`. */
  READ_SETTINGS = 'READ_SETTINGS',
  /** Keep data in the plugin's own declared tables (`context.storage`) and group writes with `persistence.transaction`. */
  PLUGIN_STORAGE = 'PLUGIN_STORAGE',
  /** Publish events on the shared event bus (events.emit / emitAsync). */
  EMIT_EVENTS = 'EMIT_EVENTS',
  /** Subscribe to events on the shared event bus (events.on / once / ...). */
  LISTEN_EVENTS = 'LISTEN_EVENTS',
  /** Resolve arbitrary host providers by token via context.get(). */
  RESOLVE_HOST_PROVIDERS = 'RESOLVE_HOST_PROVIDERS',
  /** Read an MQTT server's connection config + resolved credentials via getMqttServerConfig(). */
  ACCESS_MQTT_SERVERS = 'ACCESS_MQTT_SERVERS',
  /** Start flows from plugin-declared trigger nodes via flows.trigger(). */
  TRIGGER_FLOWS = 'TRIGGER_FLOWS',
  /** Encrypt and decrypt plugin-owned secret material through the host key service. */
  MANAGE_SECRETS = 'MANAGE_SECRETS',
  /** Contribute reader UI slots and call readerUi.invalidate(). */
  READER_UI = 'READER_UI',
  /** Register pre-start and session-end hooks that can confirm or block session starts. */
  ACCESS_HOOKS = 'ACCESS_HOOKS',
  /** Send in-app, push and email notifications to users via notifications.dispatch(). */
  SEND_NOTIFICATIONS = 'SEND_NOTIFICATIONS',
  /** Use the Bluetooth radio of administrator-approved Attractap readers through context.ble, limited to the plugin's own BLE profiles. */
  BLE_TRANSPORT = 'BLE_TRANSPORT',
  /** Authenticate NFC cards held to the plugin's own devices through context.cards. The plugin never sees card keys. */
  CARD_AUTHENTICATION = 'CARD_AUTHENTICATION',
  /** Register the plugin's own card readers through context.readers; a card held to one runs its action on its resource. */
  READER_DEVICES = 'READER_DEVICES',
  /** Set and clear the plugin's own health entries on resources through context.resourceHealth. */
  REPORT_RESOURCE_HEALTH = 'REPORT_RESOURCE_HEALTH',
  /** Add the plugin's own metrics to the SCADA feed through context.scada. */
  PUBLISH_SCADA_DATA = 'PUBLISH_SCADA_DATA',
}

/**
 * Human-readable description of each permission, surfaced to admins and plugin
 * authors. Keep in sync with the PluginPermission enum.
 */
export const PLUGIN_PERMISSION_DESCRIPTIONS: Record<PluginPermission, string> = {
  [PluginPermission.READ_USERS]: 'Read user accounts from the database.',
  [PluginPermission.ACCESS_RESOURCES]:
    'Read and write resources from the database and query resource access, maintenance windows and active sessions.',
  [PluginPermission.READ_SETTINGS]: 'Read application settings from the database.',
  [PluginPermission.PLUGIN_STORAGE]:
    "Store data in tables of the plugin's own (declared tables and migrations); no access to core tables or the database itself.",
  [PluginPermission.EMIT_EVENTS]: 'Publish events on the shared application event bus.',
  [PluginPermission.LISTEN_EVENTS]: 'Subscribe to events on the shared application event bus.',
  [PluginPermission.RESOLVE_HOST_PROVIDERS]: 'Resolve arbitrary host services by injection token.',
  [PluginPermission.ACCESS_MQTT_SERVERS]: "Read an MQTT server's connection configuration and resolved credentials.",
  [PluginPermission.TRIGGER_FLOWS]: 'Start flows from plugin-declared trigger nodes.',
  [PluginPermission.MANAGE_SECRETS]: 'Encrypt and decrypt plugin-owned secret material through the host key service.',
  [PluginPermission.READER_UI]: 'Show widgets on Attractap reader screens.',
  [PluginPermission.ACCESS_HOOKS]:
    'Ask users for confirmation or block resource session starts through pre-start hooks.',
  [PluginPermission.SEND_NOTIFICATIONS]:
    'Send notifications to users (in-app, push and email) under plugin-declared notification categories.',
  [PluginPermission.BLE_TRANSPORT]:
    'Use the Bluetooth radio of Attractap readers that an administrator opened for plugins, limited to the BLE profiles this plugin registers.',
  [PluginPermission.CARD_AUTHENTICATION]:
    "Authenticate NFC cards held to the plugin's own devices with the Attraccess card keys (UID-only cards, while an administrator allows them, by their UID alone). The plugin receives the card and its owner, never the keys.",
  [PluginPermission.READER_DEVICES]:
    "Register the plugin's own card readers and assign each one a resource its capabilities allow (today an access-only door); a card authenticated on a reader runs its action on that resource for the card owner, with the same checks as an Attractap reader.",
  [PluginPermission.REPORT_RESOURCE_HEALTH]: "Set and clear the plugin's own health entries on resources.",
  [PluginPermission.PUBLISH_SCADA_DATA]:
    "Publish the plugin's own data, on resources and on its own devices, to connected SCADA systems, and learn the pseudonym a SCADA feed uses for a user.",
};

/**
 * Returns true when the given string is a known PluginPermission value.
 */
export function isPluginPermission(value: string): value is PluginPermission {
  return Object.prototype.hasOwnProperty.call(PLUGIN_PERMISSION_DESCRIPTIONS, value);
}

/**
 * Thrown when a plugin accesses a host capability whose permission it did not
 * declare in its manifest. The message names the plugin, the capability and the
 * permission that would unlock it.
 */
export class PluginPermissionError extends Error {
  public readonly pluginName: string;
  public readonly capability: string;
  public readonly requiredPermission: PluginPermission;

  constructor(pluginName: string, capability: string, requiredPermission: PluginPermission) {
    super(
      `Plugin "${pluginName}" attempted to use "${capability}", which requires the ` +
        `"${requiredPermission}" permission. Declare it in the "permissions" array of the plugin manifest.`,
    );
    this.name = 'PluginPermissionError';
    this.pluginName = pluginName;
    this.capability = capability;
    this.requiredPermission = requiredPermission;
  }
}
