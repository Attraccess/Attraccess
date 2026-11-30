import type {
  PluginHostDataContext,
  PluginResourceHealthContext,
  PluginScadaContext,
  PluginNotificationsContext,
  PluginResourceAccessContext,
} from '@attraccess/plugins-backend-sdk';
import type { Type } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createPluginScadaContext } from '../../scada/plugin-data/plugin-scada-context';
import { ScadaPluginFeeds } from '../../scada/plugin-data/scada-plugin-feeds';
import {
  SCADA_PLUGIN_DATA_STORE,
  type ScadaPluginDataStore,
} from '../../scada/plugin-data/scada-plugin-data-store.port';
import { PluginEmailService } from '../../email/plugin-email.service';
import { NotificationDispatchService } from '../../notifications/notification-dispatch.service';
import { ResourceMaintenanceService } from '../../resources/maintenances/maintenance.service';
import { ResourceUsageService } from '../../resources/usage/sessions/resource-usage.service';
import { ResourceActivityVisibilityService } from '../../resources/usage/authorization/resource-activity-visibility.service';
import { ResourceHealthService } from '../../resources/health/resource-health.service';
import { ResourceGroupsService } from '../../resources/groups/resourceGroups.service';
import { ResourceListVisibilityService } from '../../resources/visibility/resource-list-visibility.service';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import {
  PLUGIN_CORE_LOOKUP,
  PLUGIN_HOST_DATA,
  type PluginCoreLookupPort,
  type PluginHostDataPort,
} from '../persistence/plugin-host-data.port';
import { createPluginNotificationsContext } from './plugin-notifications';
import { createResourceAccessContext } from './resource-access';
import { createPluginResourceHealthContext } from './plugin-resource-health';

/** Lazy accessors to host singletons; each call throws until the host finished bootstrapping. */
export interface PluginHostRefs {
  get<T>(token: Type<T> | symbol): T;
}

/** `context.notifications` wired to the host's dispatcher and email service. */
export function createHostNotificationsContext(pluginName: string, host: PluginHostRefs): PluginNotificationsContext {
  return createPluginNotificationsContext(pluginName, () => ({
    dispatcher: host.get(NotificationDispatchService),
    email: host.get(PluginEmailService),
    findUsers: (userIds) => host.get<PluginCoreLookupPort>(PLUGIN_CORE_LOOKUP).findRecipients(userIds),
  }));
}

/** `context.resourceHealth` wired to the host's resource health service. */
export function createHostResourceHealthContext(pluginName: string, host: PluginHostRefs): PluginResourceHealthContext {
  return createPluginResourceHealthContext(pluginName, () => host.get(ResourceHealthService));
}

/** `context.scada` wired to the host's store of plugin metrics; the SCADA feed hears of every change. */
export function createHostScadaContext(pluginName: string, host: PluginHostRefs): PluginScadaContext {
  return createPluginScadaContext(pluginName, () => ({
    store: host.get<ScadaPluginDataStore>(SCADA_PLUGIN_DATA_STORE),
    events: host.get(EventEmitter2),
    feeds: host.get(ScadaPluginFeeds),
  }));
}

/** `context.resourceAccess` wired to the host's authorization and maintenance services. */
export function createHostResourceAccessContext(host: PluginHostRefs): PluginResourceAccessContext {
  return createResourceAccessContext(() => {
    const lookup = host.get<PluginCoreLookupPort>(PLUGIN_CORE_LOOKUP);
    return {
      usage: host.get(ResourceUsageService),
      maintenance: host.get(ResourceMaintenanceService),
      rbac: host.get(RbacService),
      visibility: host.get(ResourceActivityVisibilityService),
      listVisibility: host.get(ResourceListVisibilityService),
      groups: host.get(ResourceGroupsService),
      filterOutHiddenGroupResources: (userId, resourceIds, options) =>
        host.get<PluginHostDataPort>(PLUGIN_HOST_DATA).resources.filterVisible(userId, resourceIds, options),
      findUser: (userId) => lookup.findUser(userId),
      findResource: (resourceId) => lookup.findResourceSupervision(resourceId),
      listResourceIds: () => lookup.listResourceIds(),
    };
  });
}

/** Exactly the methods of each SDK directory interface; the keys must match the interfaces one to one. */
const HOST_DATA_METHODS: { [K in keyof PluginHostDataContext]: Record<keyof PluginHostDataContext[K], true> } = {
  resources: {
    get: true,
    getNames: true,
    filterVisible: true,
    filterRequiringSupervision: true,
    listIdsInGroups: true,
    countUnhealthyEntries: true,
    listIntroducerUserIds: true,
    listDisplay: true,
  },
  users: {
    getUsernames: true,
    getDisplayNames: true,
    getLocales: true,
    isActive: true,
    listIdsWithAnyPermission: true,
  },
  settings: { getApp: true },
  flows: { findNodes: true },
};

/**
 * `context.hostData`. Every call resolves the host adapter when it is made, so a directory a plugin retained during
 * bootstrap keeps working once the host finished starting. Each directory is a frozen object with only the SDK
 * interface's methods: nothing else of the host adapter (its connection, other members) is reachable, and the
 * directory is not a thenable.
 */
export function createHostDataContext(host: PluginHostRefs): PluginHostDataContext {
  const directory = <K extends keyof PluginHostDataContext>(name: K): PluginHostDataContext[K] => {
    const forward =
      (method: string) =>
      (...args: unknown[]) => {
        const adapter = host.get<PluginHostDataPort>(PLUGIN_HOST_DATA)[name] as unknown as Record<
          string,
          (...a: unknown[]) => unknown
        >;
        return adapter[method](...args);
      };
    const methods = Object.keys(HOST_DATA_METHODS[name]).map((method) => [method, forward(method)]);
    return Object.freeze(Object.fromEntries(methods)) as PluginHostDataContext[K];
  };
  return {
    resources: directory('resources'),
    users: directory('users'),
    settings: directory('settings'),
    flows: directory('flows'),
  };
}
