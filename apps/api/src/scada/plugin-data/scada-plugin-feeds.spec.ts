import { ScadaPersonalData, type ScadaFeedRecord } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import type { ScadaFeedStore } from '../feed/scada-feed-store.port';
import { pseudonym } from '../snapshot/person';
import { ScadaPluginFeeds } from './scada-plugin-feeds';

function setUp() {
  const records: ScadaFeedRecord[] = [];
  const feed = (mqttServerId: number, personalData: ScadaPersonalData) =>
    records.push({
      mqttServerId,
      personalData,
      personalDataRevision: 0,
      enabled: true,
      pseudonymSecret: `secret-${mqttServerId}`,
    } as never);
  const store = {
    listEnabled: async () => records.filter((record) => record.enabled).map((record) => ({ ...record })),
    find: async (id: number) => records.find((record) => record.mqttServerId === id) ?? null,
  } as unknown as ScadaFeedStore;
  const feeds = new ScadaPluginFeeds(store, { decrypt: (value: string) => value } as never);
  return { feeds, feed, records };
}

/** The calls of a listener run after the read that caused them. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('ScadaPluginFeeds', () => {
  it('gives each feed its own codes, those of Attraccess itself, and only while it is set to pseudonym', async () => {
    const { feeds, feed, records } = setUp();
    feed(1, ScadaPersonalData.PSEUDONYM);
    feed(2, ScadaPersonalData.PSEUDONYM);
    feed(3, ScadaPersonalData.NAME);
    const [one, two, named] = await feeds.list();

    expect(await feeds.pseudonym(one, 42)).toBe(pseudonym('secret-1', 42));
    expect(await feeds.pseudonym(two, 42)).toBe(pseudonym('secret-2', 42));
    expect(await feeds.pseudonym(named, 42)).toBeNull();
    expect(await feeds.pseudonym({ id: 9, version: one.version }, 42)).toBeNull();
    records[0].pseudonymSecret = 'regenerated';
    expect(await feeds.pseudonym(one, 42)).toBeNull();
    records[1].enabled = false;
    expect(await feeds.pseudonym(two, 42)).toBeNull();
  });

  it('versions a feed by its setting, how often that changed, and its pseudonym secret', async () => {
    const { feeds, feed, records } = setUp();
    feed(1, ScadaPersonalData.NAME);
    const versions = [(await feeds.list())[0].version];
    records[0].personalData = ScadaPersonalData.PSEUDONYM;
    versions.push((await feeds.list())[0].version);
    records[0].pseudonymSecret = 'regenerated';
    versions.push((await feeds.list())[0].version);
    // Back to the first setting, as the second change of the setting.
    Object.assign(records[0], { personalData: ScadaPersonalData.NAME, personalDataRevision: 2 });
    records[0].pseudonymSecret = 'secret-1';
    versions.push((await feeds.list())[0].version);

    expect(new Set(versions).size).toBe(4);
    expect(await feeds.current({ id: 1, version: versions[0] })).toBeNull();
    expect(await feeds.current({ id: 1, version: versions[3] })).toMatchObject({ personalData: 'name' });
  });

  it('tells a watcher the feeds at once and then only what changed, until it stops', async () => {
    const { feeds, feed, records } = setUp();
    feed(1, ScadaPersonalData.OFF);
    const listener = jest.fn();
    const stop = feeds.watch('acme', listener);
    await feeds.refresh();
    await feeds.refresh();
    await settled();
    expect(listener).toHaveBeenCalledTimes(1);

    records[0].personalData = ScadaPersonalData.NAME;
    await feeds.refresh();
    await settled();
    expect(listener).toHaveBeenLastCalledWith([expect.objectContaining({ id: 1, personalData: 'name' })]);
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    records[0].enabled = false;
    await feeds.refresh();
    await settled();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('calls a listener that failed again at the next look, without holding up the others', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { feeds, feed } = setUp();
    feed(1, ScadaPersonalData.NAME);
    const failing = jest.fn().mockRejectedValueOnce(new Error('plugin broke'));
    const other = jest.fn();
    feeds.watch('broken', failing);
    feeds.watch('acme', other);
    await feeds.refresh();
    await settled();
    await feeds.refresh();
    await settled();

    expect(failing).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Plugin broken'));
    warn.mockRestore();
  });
});
