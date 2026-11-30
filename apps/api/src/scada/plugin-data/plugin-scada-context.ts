import { ScadaPersonalData, type ScadaPluginDataRecord } from '@attraccess/application-models';
import type { PluginScadaContext, PluginScadaTarget, PluginScadaValue } from '@attraccess/plugins-backend-sdk';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import { valuesForFeed } from '../snapshot/plugin-metrics';
import { ScadaPluginDataChangedEvent } from './scada-plugin-data-changed.event';
import type { ScadaPluginDataStore, ScadaPluginDataTarget } from './scada-plugin-data-store.port';
import type { ScadaPluginFeeds } from './scada-plugin-feeds';
import { assertTargetAllowed, feedOf, metricDefinitions, metricValue, targetOf } from './scada-plugin-validation';

export interface PluginScadaHost {
  store: ScadaPluginDataStore;
  events: EventEmitter2;
  feeds: ScadaPluginFeeds;
}

/** Plugins uninstalled since the last restart: their runtime keeps running until then, and its writes are ignored. */
const retiredPlugins = new Set<string>();

export const retirePluginScada = (pluginName: string): void => void retiredPlugins.add(pluginName);
export const unretirePluginScada = (pluginName: string): void => void retiredPlugins.delete(pluginName);

type Metrics = ScadaPluginDataRecord['metrics'];
type Values = ScadaPluginDataRecord['values'];

/** What stays of the values when a target is declared again: those of metrics that keep name, type and `personal`. */
function keptValues(
  previous: ScadaPluginDataRecord | null,
  metrics: Metrics,
): Pick<ScadaPluginDataRecord, 'values' | 'feedValues'> {
  const kept = new Set(
    metrics
      .filter((metric) =>
        previous?.metrics.some(
          (before) => before.name === metric.name && before.type === metric.type && before.personal === metric.personal,
        ),
      )
      .map((metric) => metric.name),
  );
  const keep = (values: Values): Values =>
    Object.fromEntries(Object.entries(values).filter(([name]) => kept.has(name)));
  return {
    values: keep(previous?.values ?? {}),
    feedValues: Object.fromEntries(
      Object.entries(previous?.feedValues ?? {}).map(([id, written]) => [
        id,
        { version: written.version, values: keep(written.values) },
      ]),
    ),
  };
}

/** The values to store, converted to their metrics' types. Throws for what does not fit the call. */
function storableValues(record: ScadaPluginDataRecord, entries: [string, unknown][], personal: boolean) {
  return entries.map(([name, value]) => {
    const metric = record.metrics.find((entry) => entry.name === name);
    if (!metric) throw new Error(`SCADA metric "${name}" was not declared`);
    if (metric.personal !== personal) {
      throw new Error(
        personal
          ? `SCADA metric "${name}" is not personal: set it for all feeds with set()`
          : `SCADA metric "${name}" is personal: set it for each feed with setPersonal()`,
      );
    }
    return [name, metricValue(metric, value)] as const;
  });
}

/** The entries that differ from what is stored. */
const changesTo = (stored: Values, next: ReturnType<typeof storableValues>) =>
  next.filter(([name, value]) => (stored[name] ?? null) !== value);

/**
 * `context.scada` of one plugin. Everything is stored under the plugin's name, so it can neither read nor write
 * another plugin's metrics. The calls of one plugin run one after the other, in the order they were made.
 */
export function createPluginScadaContext(pluginName: string, getHost: () => PluginScadaHost): PluginScadaContext {
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = (work: () => Promise<void>): Promise<void> => {
    const run = queue.then(() => (retiredPlugins.has(pluginName) ? undefined : work()));
    queue = run.catch(() => undefined);
    return run;
  };
  const announce = ({ resourceId }: ScadaPluginDataTarget, everywhere = false) =>
    getHost().events.emit(
      ScadaPluginDataChangedEvent.EVENT_NAME,
      new ScadaPluginDataChangedEvent(pluginName, resourceId, everywhere),
    );
  const personal = (metrics: readonly { personal: boolean }[] | undefined) =>
    metrics?.some((metric) => metric.personal) ?? false;
  /** The steps `set` and `setPersonal` share; `store` says whether it changed anything. */
  const write = async (
    target: PluginScadaTarget,
    values: Record<string, PluginScadaValue>,
    store: (
      into: ScadaPluginDataStore,
      record: ScadaPluginDataRecord,
      resolved: ScadaPluginDataTarget,
      entries: [string, unknown][],
    ) => Promise<boolean>,
  ): Promise<void> => {
    const resolved = targetOf(target);
    // Copied now: the caller may change its object while earlier calls run.
    const entries: [string, unknown][] = Object.entries({ ...values });
    await inOrder(async () => {
      const { store: data } = getHost();
      const record = await data.find(pluginName, resolved);
      if (!record) {
        // An unknown resource was skipped by define, and is skipped here too.
        if (resolved.resourceId !== null && !(await data.resourceExists(resolved.resourceId))) return;
        throw new Error(`Declare the SCADA metrics of ${JSON.stringify(target)} with define() before setting them`);
      }
      if (await store(data, record, resolved, entries)) announce(resolved);
    });
  };

  return {
    async define(definition) {
      const target = targetOf(definition?.target);
      const metrics = metricDefinitions(definition.metrics, target);
      await inOrder(async () => {
        const { store } = getHost();
        const previous = await store.find(pluginName, target);
        if (previous && JSON.stringify(previous.metrics) === JSON.stringify(metrics)) return;
        // Each birth and reconcile reads and publishes every target: their number stays bounded.
        if (!previous) assertTargetAllowed(await store.countTargets(pluginName));
        const saved = await store.save({ pluginName, ...target, metrics, ...keptValues(previous, metrics) });
        // A plugin with personal metrics is off by default in every feed, on all of its targets.
        if (saved) announce(target, personal(previous?.metrics) !== personal(metrics));
      });
    },

    async set(target, values) {
      await write(target, values, async (store, record, resolved, entries) => {
        const changed = changesTo(record.values, storableValues(record, entries, false));
        if (changed.length === 0) return false;
        await store.mergeValues(pluginName, resolved, Object.fromEntries(changed));
        return true;
      });
    },

    async setPersonal(feed, target, values) {
      const ref = feedOf(feed);
      await write(target, values, async (store, record, resolved, entries) => {
        const next = storableValues(record, entries, true);
        // Nothing is stored for a feed without personal data, or one that changed since the plugin saw it.
        const current = await getHost().feeds.current(ref);
        if (!current || current.personalData === ScadaPersonalData.OFF) return false;
        const changed = changesTo(valuesForFeed(record, ref), next);
        if (changed.length === 0) return false;
        await store.mergeFeedValues(pluginName, resolved, current, Object.fromEntries(changed));
        return true;
      });
    },

    feeds: async () => (retiredPlugins.has(pluginName) ? [] : getHost().feeds.list()),

    watchFeeds(listener) {
      // An uninstalled plugin's listener is let go at its next call, so that it costs nothing until the restart.
      const stop = getHost().feeds.watch(pluginName, (feeds) => {
        if (!retiredPlugins.has(pluginName)) return listener(feeds);
        stop();
        return undefined;
      });
      return stop;
    },

    async pseudonym(feed, userId) {
      if (!Number.isSafeInteger(userId) || userId <= 0) {
        throw new Error(`SCADA pseudonym: ${JSON.stringify(userId)} is not a user id`);
      }
      const ref = feedOf(feed);
      return retiredPlugins.has(pluginName) ? null : getHost().feeds.pseudonym(ref, userId);
    },

    async list() {
      return (await getHost().store.list({ pluginName })).map(({ resourceId, deviceKey }) =>
        resourceId === null ? { deviceKey: deviceKey as string } : { resourceId },
      );
    },

    async remove(target) {
      const resolved = targetOf(target);
      await inOrder(async () => {
        const { store } = getHost();
        const previous = await store.find(pluginName, resolved);
        if (await store.delete(pluginName, resolved)) announce(resolved, personal(previous?.metrics));
      });
    },
  };
}
