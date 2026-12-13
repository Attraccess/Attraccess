import type { PluginResourceDisplayModel, PluginResourceModel } from '@attraccess/application-models';
import type { PluginTransactionScope } from './plugin-persistence';

/**
 * Read-only host data a plugin may look up. It replaces direct access to host tables: every answer is a neutral
 * model or a plain value, never an entity or a query handle, so it does not depend on the database engine.
 * Every group has its own permission; calling a method without it throws a PluginPermissionError.
 */

/** Resource lookups. Requires ACCESS_RESOURCES. Unknown and deleted resources are skipped. */
export interface PluginResourceDirectory {
  /**
   * The resource, or null. With `scope` (an open scope of `context.persistence.transaction`) the read runs inside that
   * transaction, so a value the plugin decides on cannot change before it commits.
   */
  get(resourceId: number, scope?: PluginTransactionScope): Promise<PluginResourceModel | null>;
  /** Names of the existing resources among `resourceIds`. */
  getNames(resourceIds: number[]): Promise<Map<number, string>>;
  /**
   * Name and image of the existing resources among `resourceIds`, or of every resource when `resourceIds` is omitted,
   * sorted by name. For screens that show resources to people.
   */
  listDisplay(resourceIds?: number[]): Promise<PluginResourceDisplayModel[]>;
  /**
   * The subset of `resourceIds` (existing resources) the user may see. Core hides resources that only belong to hidden
   * resource groups unless the user is an introducer of the group or holds a granted group introduction.
   * `seeAll` skips that rule, for callers that already established `resources.update`.
   *
   * @deprecated This applies only the hidden-group rule, not core's "who can see the machine list" setting. To decide
   * what a person may see, use `context.resourceAccess.filterVisible` (or `canSee`, `listVisibleResourceIds`), and
   * the `ResourceVisible` decorator on `resources/:resourceId` routes.
   */
  filterVisible(userId: number, resourceIds: number[], options?: { seeAll?: boolean }): Promise<number[]>;
  /** The subset of `resourceIds` whose sessions always need a supervisor (`supervision_required`). */
  filterRequiringSupervision(resourceIds: number[]): Promise<number[]>;
  /** Ids of all resources in the given resource groups. */
  listIdsInGroups(groupIds: number[]): Promise<number[]>;
  /** Health entries of the resource that are currently unhealthy (a resource may carry several). */
  countUnhealthyEntries(resourceId: number): Promise<number>;
  /**
   * Ids of users who are introducers or maintainers of the resource or of one of its groups. Soft-deleted users
   * are skipped.
   */
  listIntroducerUserIds(resourceId: number): Promise<number[]>;
}

/** User lookups. Requires READ_USERS. Soft-deleted users are skipped, unless stated otherwise. */
export interface PluginUserDirectory {
  /** Login names. Kept for compatibility: show people `getDisplayNames` instead. */
  getUsernames(userIds: number[]): Promise<Map<number, string>>;
  /** The name to show for each existing user: "First Last", or the username when no name is set. */
  getDisplayNames(userIds: number[]): Promise<Map<number, string>>;
  /** The preferred language tag of each existing user (null when the user stored none). */
  getLocales(userIds: number[]): Promise<Map<number, string | null>>;
  /** Whether the account exists, is not soft-deleted and not disabled. */
  isActive(userId: number): Promise<boolean>;
  /** Ids of users who hold at least one of the RBAC permissions through a role. */
  listIdsWithAnyPermission(permissionKeys: string[]): Promise<number[]>;
}

/** Application settings. Requires READ_SETTINGS. */
export interface PluginSettingsDirectory {
  /** Value of an application setting (`app/<key>`), trimmed; null when unset or blank. */
  getApp(key: string): Promise<string | null>;
}

/** A flow node as the host stores it, with the names of its owner. */
export interface PluginFlowNodeReference {
  id: string;
  type: string;
  /** The resource of the node's flow, or null for a node of a global flow. This tells the two kinds apart. */
  resourceId: number | null;
  resourceName: string | null;
  /** The flow that contains the node: one of the resource's flows or a global flow. Hosts before ATT-1204 send null for resource flows. */
  flowId: number | null;
  flowName: string | null;
  data: Record<string, unknown>;
}

/**
 * Selects flow nodes. All given conditions must match. `data` conditions compare a top-level key of the node data
 * (keys are plain identifiers).
 */
export interface PluginFlowNodeQuery {
  /** Exact node type, for example `output.device.control`. */
  type?: string;
  /** Node types starting with this prefix, for example `plugin.example.`. */
  typePrefix?: string;
  /** Top-level data keys that must equal the value. */
  dataEquals?: Record<string, string | number>;
  /** Top-level data keys whose value must be one of the listed values. */
  dataIn?: Record<string, ReadonlyArray<string | number>>;
  /** Nodes owned by this resource. */
  resourceId?: number;
  /** Excludes nodes owned by this resource; nodes of global flows stay. */
  excludeResourceId?: number;
  /** Excludes the nodes of this flow (resource or global); nodes of every other flow stay. */
  excludeFlowId?: number;
  /** Ascending node id order and a row limit (default order is unspecified). */
  orderById?: boolean;
  limit?: number;
}

/** Flow node lookups. Requires TRIGGER_FLOWS. */
export interface PluginFlowDirectory {
  findNodes(query: PluginFlowNodeQuery): Promise<PluginFlowNodeReference[]>;
}

/** Read-only host data, grouped by the permission that guards it. */
export interface PluginHostDataContext {
  readonly resources: PluginResourceDirectory;
  readonly users: PluginUserDirectory;
  readonly settings: PluginSettingsDirectory;
  readonly flows: PluginFlowDirectory;
}
