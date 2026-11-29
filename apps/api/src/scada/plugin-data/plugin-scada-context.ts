import type { ScadaPluginDataRecord } from '@attraccess/application-models';
import type { PluginScadaContext } from '@attraccess/plugins-backend-sdk';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import { ScadaPluginDataChangedEvent } from './scada-plugin-data-changed.event';
import type { ScadaPluginDataStore, ScadaPluginDataTarget } from './scada-plugin-data-store.port';
import { assertTargetAllowed, metricDefinitions, metricValue, targetOf } from './scada-plugin-validation';

export interface PluginScadaHost {
  store: ScadaPluginDataStore;
  events: EventEmitter2;
}

/** Plugins uninstalled since the last restart: their runtime keeps running until then, and its writes are ignored. */
const retiredPlugins = new Set<string>();

export const retirePluginScada = (pluginName: string): void => void retiredPlugins.add(pluginName);
export const unretirePluginScada = (pluginName: string): void => void retiredPlugins.delete(pluginName);

const keptValues = (previous: ScadaPluginDataRecord | null, metrics: ScadaPluginDataRecord['metrics']) =>
  Object.fromEntries(
    metrics.flatMap((metric) => {
      const before = previous?.metrics.find((entry) => entry.name === metric.name && entry.type === metric.type);
      return before && previous && metric.name in previous.values ? [[metric.name, previous.values[metric.name]]] : [];
    }),
  );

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
        const saved = await store.save({ pluginName, ...target, metrics, values: keptValues(previous, metrics) });
        // A plugin with personal metrics is off by default in every feed, on all of its targets.
        if (saved) announce(target, personal(previous?.metrics) !== personal(metrics));
      });
    },

    async set(target, values) {
      const resolved = targetOf(target);
      // Copied now: the caller may change its object while earlier calls run.
      const entries = Object.entries({ ...values });
      await inOrder(async () => {
        const { store } = getHost();
        const record = await store.find(pluginName, resolved);
        if (!record) {
          // An unknown resource was skipped by define, and is skipped here too.
          if (resolved.resourceId !== null && !(await store.resourceExists(resolved.resourceId))) return;
          throw new Error(`Declare the SCADA metrics of ${JSON.stringify(target)} with define() before setting them`);
        }
        const changed = entries.flatMap(([name, value]) => {
          const metric = record.metrics.find((entry) => entry.name === name);
          if (!metric) throw new Error(`SCADA metric "${name}" was not declared`);
          const next = metricValue(metric, value);
          return (record.values[name] ?? null) === next ? [] : [[name, next] as const];
        });
        if (changed.length === 0) return;
        await store.mergeValues(pluginName, resolved, Object.fromEntries(changed));
        announce(resolved);
      });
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
