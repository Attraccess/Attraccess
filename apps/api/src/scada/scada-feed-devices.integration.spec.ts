import { Attractap, Resource, ResourceMeter } from '@attraccess/database-entities';
import { ResourceType, ScadaPersonalData } from '@attraccess/application-models';
import type { PluginScadaFeed, PluginScadaMetricDefinition } from '@attraccess/plugins-backend-sdk';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { READER_METRICS, RESOURCE_METRICS } from './catalogue/scada-catalogue';
import { ScadaChangeListener } from './feed/scada-change.listener';
import { createPluginScadaContext } from './plugin-data/plugin-scada-context';
import { pseudonym } from './snapshot/person';
import { ScadaPluginDataChangedEvent } from './plugin-data/scada-plugin-data-changed.event';
import type { ScadaTestInstance } from '../database/adapters/scada/scada-instance.test-fixture';
import { eventually, sleep, type Received } from './testing/scada-host.test-fixture';
import { expectTypes, useScadaBroker } from '../database/adapters/scada/scada-broker.test-fixture';

jest.setTimeout(120_000);

/**
 * Device lifecycle on a real broker (mosquitto) and database: resources, meters, readers and what plugins publish are
 * born, reborn and killed as they come, change and go.
 */
describe('SCADA feed devices on a real broker', () => {
  const t = useScadaBroker();

  /** The domain events of the instance reach its feed as the module's listener passes them on. */
  const listenerOf = (instance: ScadaTestInstance) => new ScadaChangeListener(instance.manager, instance.pluginData);

  /** `context.scada` of the plugin `acme`, on the real store, its events passed on by the listener. */
  const acmeScada = (instance: ScadaTestInstance) => {
    const events = new EventEmitter2();
    const listener = listenerOf(instance);
    events.on(ScadaPluginDataChangedEvent.EVENT_NAME, (event: ScadaPluginDataChangedEvent) =>
      listener.onPluginData(event),
    );
    return createPluginScadaContext('acme', () => ({
      store: instance.pluginData,
      events,
      feeds: instance.pluginFeeds,
    }));
  };

  const metric = (name: string, type: PluginScadaMetricDefinition['type']): PluginScadaMetricDefinition => ({
    name,
    type,
    description: { en: name, de: name },
    personal: false,
  });

  const valuesOf = (message: Received) =>
    Object.fromEntries([...message.metrics.values()].map(({ name, value }) => [name, value]));

  it('births, rebirths and kills devices as resources and meters come and go', async () => {
    const instance = t.start();
    await t.enable(instance);
    await t.births([`resource-${t.resourceId}`]);
    t.host.skip();

    const added = await t.source.getRepository(Resource).save({ name: 'Lathe', type: ResourceType.Machine });
    instance.manager.changed({ kind: 'resource', ids: [added.id] });
    const newBirth = await t.host.next('DBIRTH', `resource-${added.id}`);
    expect(newBirth.metrics.get('Info/Name')?.value).toBe('Lathe');
    // Directly after it, its values as data.
    const newValues = t.host.messages[t.host.messages.indexOf(newBirth) + 1];
    expect(newValues).toBeDefined();
    expect([newValues.type, newValues.device]).toEqual(['DDATA', `resource-${added.id}`]);
    expect(valuesOf(newValues)).toEqual(valuesOf(newBirth));

    const meter = await t.source.getRepository(ResourceMeter).save({ resourceId: t.resourceId, name: 'Energy kWh' });
    instance.manager.changed({ kind: 'resource', ids: [t.resourceId] });
    await t.host.next('DDEATH', `resource-${t.resourceId}`);
    const reborn = await t.host.next('DBIRTH', `resource-${t.resourceId}`);
    expect(reborn.metrics.get(`Meter/${meter.id}/Name`)?.value).toBe('Energy kWh');
    expectTypes(reborn, RESOURCE_METRICS);
    const rebornValues = await t.host.next('DDATA', `resource-${t.resourceId}`);
    expect(t.host.messages.indexOf(rebornValues)).toBe(t.host.messages.indexOf(reborn) + 1);
    expect(valuesOf(rebornValues)).toEqual(valuesOf(reborn));

    await t.source.getRepository(Resource).softDelete(added.id);
    instance.manager.changed({ kind: 'resource', ids: [added.id] });
    await t.host.next('DDEATH', `resource-${added.id}`);
  });

  it('reports readers going online and offline on whichever instance holds them', async () => {
    const leader = t.start(await t.valkeyCluster('a'));
    await t.enable(leader);
    const reader = await t.source
      .getRepository(Attractap)
      .save({ name: 'Door reader', resources: [{ id: t.resourceId } as Resource] });
    await t.births([`resource-${t.resourceId}`]);
    await leader.manager.reconcile();
    const birth = await t.host.next('DBIRTH', `reader-${reader.id}`);
    expect(birth.metrics.get('Online')?.value).toBe(false);
    expectTypes(birth, READER_METRICS);
    // Its values follow, in the birth of the node or after a birth of its own.
    await eventually(
      () => t.host.messages.some((m) => m.type === 'DDATA' && m.device === `reader-${reader.id}`),
      'the values of the reader',
    );
    const other = t.start(await t.valkeyCluster('b'));
    await other.manager.refresh();
    t.host.skip();

    other.cluster.presence.socketConnected(reader.id, 'socket-1');
    expect((await t.host.next('DDATA', `reader-${reader.id}`)).metrics.get('Online')?.value).toBe(true);
    await eventually(
      () => t.host.messages.some((m) => m.metrics.get('Readers/Online')?.value === 1),
      'the resource reader count',
    );

    t.host.skip();
    other.cluster.presence.socketDisconnected(reader.id, 'socket-1');
    expect((await t.host.next('DDATA', `reader-${reader.id}`)).metrics.get('Online')?.value).toBe(false);
  });

  it('kills the device of a deleted reader on the next read of all readers', async () => {
    const instance = t.start();
    const reader = await t.source
      .getRepository(Attractap)
      .save({ name: 'Door reader', resources: [{ id: t.resourceId } as Resource] });
    await t.enable(instance);
    const { born } = await t.births([`resource-${t.resourceId}`, `reader-${reader.id}`]);
    expect(born[0].metrics.get('Readers/Total')?.value).toBe(1);
    t.host.skip();

    await t.source.getRepository(Attractap).delete(reader.id);
    listenerOf(instance).onReaderChanged();
    const [, data] = await t.host.all([
      ['DDEATH', `reader-${reader.id}`],
      ['DDATA', `resource-${t.resourceId}`],
    ]);
    expect(data.metrics.get('Readers/Total')?.value).toBe(0);
    await sleep(400);
    expect(t.host.unread).toEqual([]);
  });

  it('never publishes what a plugin wrote for another Personal data setting', async () => {
    t.world.activePlugins.add('acme');
    const instance = t.start();
    const scada = acmeScada(instance);
    const device = 'plugin-acme-booking';
    const target = { deviceKey: 'booking' };
    // `Online` is not personal: the device is born in every setting, Off included.
    await scada.define({
      target,
      metrics: [metric('Online', 'Boolean'), { ...metric('Holder', 'String'), personal: true }],
    });
    await scada.set(target, { Online: true });
    // What a plugin does: write each feed the way its setting asks, and again whenever the feeds change.
    const written: PluginScadaFeed[][] = [];
    const stop = scada.watchFeeds(async (feeds) => {
      for (const feed of feeds) {
        const holder = feed.personalData === 'name' ? 'Zebulon' : await scada.pseudonym(feed, t.userId);
        if (holder) await scada.setPersonal(feed, target, { Holder: `booked by ${holder}` });
      }
      written.push(feeds);
    });

    await t.enable(instance, { personalData: ScadaPersonalData.NAME, pluginCategories: { acme: true } });
    const named = (message: Received) => message.metrics.get('Holder')?.value === 'booked by Zebulon';
    /** Any message, of any device, whose bytes hold a part of the person's name. */
    const naming = (message: Received) =>
      ['Zebulon', 'Quixote', 'zed.secretuser'].some((part) => message.raw.includes(part));
    // Data, not the birth: the values that follow a birth may carry the name too.
    await eventually(
      () => t.host.messages.some((m) => m.type === 'DDATA' && m.device === device && named(m)),
      'the name',
    );
    const [stale] = written.at(-1) as PluginScadaFeed[];
    t.host.skip();

    await t.enable(instance, { personalData: ScadaPersonalData.PSEUDONYM, pluginCategories: { acme: true } });
    // A write for the setting the feed no longer has is dropped.
    await scada.setPersonal(stale, target, { Holder: 'booked by Zebulon' });
    const code = pseudonym('secret', t.userId);
    // Data again, not the birth: otherwise the values that follow it would land among the Off messages below.
    await eventually(
      () =>
        t.host.messages.some(
          (m) => m.type === 'DDATA' && m.device === device && m.metrics.get('Holder')?.value === `booked by ${code}`,
        ),
      'the pseudonym',
    );
    expect(t.host.unread.filter(named)).toEqual([]);
    expect(t.host.unread.filter(naming)).toEqual([]);

    // Off: nothing personal, whatever is stored.
    stop();
    t.host.skip();
    const from = t.host.messages.length;
    await t.enable(instance, { personalData: ScadaPersonalData.OFF, pluginCategories: { acme: true } });
    const { born } = await t.births([`resource-${t.resourceId}`, device]);
    expect(valuesOf(born[1])).toEqual({ Online: true });
    // A later change as the barrier: everything this feed published up to it was read.
    await scada.set(target, { Online: false });
    await t.host.next('DDATA', device);
    const offMessages = t.host.messages.slice(from);
    expect(offMessages.at(-1)?.metrics.get('Online')?.value).toBe(false);
    expect(offMessages.filter((message) => message.metrics.has('Holder'))).toEqual([]);
    expect(offMessages.filter(naming)).toEqual([]);
    expect(offMessages.filter((message) => message.raw.includes(code))).toEqual([]);
  });

  it('births, updates, rebirths and kills what a plugin publishes, and drops it when the plugin stops', async () => {
    t.world.activePlugins.add('acme');
    const instance = t.start();
    const scada = acmeScada(instance);
    const resource = `resource-${t.resourceId}`;
    const press = 'plugin-acme-press-1';
    const oven = 'plugin-acme-oven';
    // Declared and set before the feed starts: the births carry the values, no plugin is asked again.
    await scada.define({
      target: { deviceKey: 'press-1' },
      metrics: [metric('Online', 'Boolean'), metric('Force', 'Double')],
    });
    await scada.set({ deviceKey: 'press-1' }, { Online: true, Force: 12.5 });
    await scada.define({ target: { deviceKey: 'oven' }, metrics: [metric('Temperature', 'Int32')] });
    await scada.set({ deviceKey: 'oven' }, { Temperature: 180 });
    await scada.define({ target: { resourceId: t.resourceId }, metrics: [metric('Pressure', 'Double')] });
    await scada.set({ resourceId: t.resourceId }, { Pressure: 2.5 });

    await t.enable(instance);
    const { born } = await t.births([resource, press, oven]);
    expect(born[0].metrics.get('Plugins/acme/Pressure')).toMatchObject({ type: 'Double', value: 2.5 });
    expectTypes(
      { ...born[0], metrics: new Map([...born[0].metrics].filter(([name]) => !name.startsWith('Plugins/'))) },
      RESOURCE_METRICS,
    );
    expect(valuesOf(born[1])).toEqual({ Online: true, Force: 12.5 });
    expect(born[1].metrics.get('Force')?.type).toBe('Double');
    expect(valuesOf(born[2])).toEqual({ Temperature: 180 });
    expect(born[2].metrics.get('Temperature')?.type).toBe('Int32');

    // A value changes: data of that device, with that metric only.
    t.host.skip();
    await scada.set({ deviceKey: 'press-1' }, { Force: 14 });
    expect(valuesOf(await t.host.next('DDATA', press))).toEqual({ Force: 14 });
    await scada.set({ resourceId: t.resourceId }, { Pressure: 3 });
    expect(valuesOf(await t.host.next('DDATA', resource))).toEqual({ 'Plugins/acme/Pressure': 3 });

    // The definition changes: the device is born again with the values it kept.
    t.host.skip();
    await scada.define({
      target: { deviceKey: 'press-1' },
      metrics: [metric('Online', 'Boolean'), metric('Force', 'Double'), metric('Strokes', 'Int64')],
    });
    await t.host.next('DDEATH', press);
    expect(valuesOf(await t.host.next('DBIRTH', press))).toEqual({ Online: true, Force: 14, Strokes: null });
    // Nulls go out as data too.
    expect(valuesOf(await t.host.next('DDATA', press))).toEqual({ Online: true, Force: 14, Strokes: null });

    // The plugin removes the device: it dies.
    t.host.skip();
    await scada.remove({ deviceKey: 'press-1' });
    await t.host.next('DDEATH', press);
    await sleep(400);
    expect(t.host.unread).toEqual([]);

    // The plugin stops publishing (uninstalled, or it lost the permission): its device dies, and the resource is born
    // again without its metrics.
    t.world.activePlugins.delete('acme');
    await instance.manager.reconcile();
    const [, , reborn] = await t.host.all([
      ['DDEATH', oven],
      ['DDEATH', resource],
      ['DBIRTH', resource],
      ['DDATA', resource],
    ]);
    expect([...reborn.metrics.keys()].filter((name) => name.startsWith('Plugins/'))).toEqual([]);
    await sleep(400);
    expect(t.host.unread.filter((message) => message.device === press)).toEqual([]);
  });
});
