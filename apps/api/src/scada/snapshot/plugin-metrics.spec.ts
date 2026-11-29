import { ScadaPersonalData, type ScadaPluginDataRecord } from '@attraccess/application-models';
import { MetricWriter } from './metric-writer';
import { addPluginMetrics, effectivePluginCategories } from './plugin-metrics';
import { options } from './resource-metrics.test-fixture';

const metric = (name: string, personal: boolean) =>
  ({ name, type: 'String', personal, description: { en: name, de: name } }) as const;

const record = (pluginName: string, resourceId: number, personal: boolean): ScadaPluginDataRecord => ({
  pluginName,
  resourceId,
  deviceKey: null,
  metrics: personal ? [metric('Badge', true)] : [metric('Mode', false)],
  values: personal ? { Badge: 'Zebulon Quixote' } : { Mode: 'auto' },
});

/** Two resources of one plugin: only the first carries a personal metric. */
const records = [record('acme', 1, true), record('acme', 2, false), record('plain', 1, false)];
const contributors = [
  { pluginName: 'acme', hasPersonalMetrics: true },
  { pluginName: 'plain', hasPersonalMetrics: false },
];

const publish = (chosen: Record<string, boolean>, personalData: ScadaPersonalData, resourceId: number) => {
  const publishOptions = options({
    personalData,
    pluginCategories: effectivePluginCategories(chosen, contributors),
  });
  const writer = new MetricWriter({}, publishOptions);
  addPluginMetrics(
    writer,
    records.filter((entry) => entry.resourceId === resourceId),
    publishOptions,
    (plugin, name) => `Plugins/${plugin}/${name}`,
  );
  return Object.fromEntries([...writer.metrics.values()].map((entry) => [entry.name, entry.value]));
};

describe('plugin metrics', () => {
  it('leaves a plugin with personal metrics out on every resource until it is switched on', () => {
    expect(publish({}, ScadaPersonalData.NAME, 1)).toEqual({ 'Plugins/plain/Mode': 'auto' });
    // Its resource without a personal metric does not get the plugin either: the plugin is in or out as a whole.
    expect(publish({}, ScadaPersonalData.NAME, 2)).toEqual({});
  });

  it('publishes a personal plugin that is switched on, with its personal metrics while personal data is on', () => {
    expect(publish({ acme: true }, ScadaPersonalData.NAME, 1)).toEqual({
      'Plugins/acme/Badge': 'Zebulon Quixote',
      'Plugins/plain/Mode': 'auto',
    });
    expect(publish({ acme: true }, ScadaPersonalData.NAME, 2)).toEqual({ 'Plugins/acme/Mode': 'auto' });
  });

  it('drops personal metrics while personal data is off, even of a plugin that is switched on', () => {
    expect(publish({ acme: true }, ScadaPersonalData.OFF, 1)).toEqual({ 'Plugins/plain/Mode': 'auto' });
    expect(publish({ acme: true }, ScadaPersonalData.OFF, 2)).toEqual({ 'Plugins/acme/Mode': 'auto' });
  });

  // Documented: the host cannot pseudonymize what a plugin set, so the value goes out unchanged.
  it('publishes a personal plugin metric unchanged in pseudonym mode', () => {
    expect(publish({ acme: true }, ScadaPersonalData.PSEUDONYM, 1)['Plugins/acme/Badge']).toBe('Zebulon Quixote');
  });

  it('lets a switched off plugin without personal metrics stay off', () => {
    expect(publish({ plain: false }, ScadaPersonalData.OFF, 1)).toEqual({});
  });

  it('judges a plugin that began contributing after the defaults were resolved by its own record', () => {
    const unresolved = options({ personalData: ScadaPersonalData.NAME });
    const writer = new MetricWriter({}, unresolved);
    addPluginMetrics(writer, [record('late', 1, true), record('fresh', 1, false)], unresolved, (p, n) => `${p}/${n}`);
    expect([...writer.metrics.keys()]).toEqual(['fresh/Mode']);
  });

  it('keeps choices of plugins that contribute nothing right now', () => {
    expect(effectivePluginCategories({ gone: true }, contributors)).toEqual({ gone: true, acme: false, plain: true });
  });
});
