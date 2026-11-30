import { ScadaPersonalData, type ScadaFeedRecord } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { LicenseError } from '../../license/license.service';
import type { ScadaFeedStore } from '../feed/scada-feed-store.port';
import { publishedPerson } from '../snapshot/person';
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
    listEnabled: jest.fn(async () => records.filter((record) => record.enabled).map((record) => ({ ...record }))),
    find: async (id: number) => records.find((record) => record.mqttServerId === id) ?? null,
  };
  /** What the license check does: pass, fail as a license without the module, or fail otherwise. */
  const license = { check: 'licensed' as 'licensed' | 'unlicensed' | 'unavailable' };
  const verifyLicense = async () => {
    if (license.check === 'unlicensed') throw new LicenseError('no scada module');
    if (license.check === 'unavailable') throw new Error('database away');
    return {};
  };
  const feeds = new ScadaPluginFeeds(
    store as unknown as ScadaFeedStore,
    { decrypt: (value: string) => value } as never,
    {
      verifyLicense,
    } as never,
  );
  return { feeds, feed, records, store, license };
}

/** The calls of a listener run after the read that caused them. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

/** How the feed itself publishes the user, e.g. as `Session/User`. */
const coreCode = (secret: string, userId: number) =>
  publishedPerson(ScadaPersonalData.PSEUDONYM, secret, new Map())(userId);

describe('ScadaPluginFeeds', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gives each feed its own codes, those of Attraccess itself, and only while it is set to pseudonym', async () => {
    const { feeds, feed, records } = setUp();
    feed(1, ScadaPersonalData.PSEUDONYM);
    feed(2, ScadaPersonalData.PSEUDONYM);
    feed(3, ScadaPersonalData.NAME);
    feed(4, ScadaPersonalData.OFF);
    const [one, two, named, off] = await feeds.list();

    expect(await feeds.pseudonym(one, 42)).toBe(coreCode('secret-1', 42));
    expect(await feeds.pseudonym(one, 42)).toMatch(/^[0-9a-f]{16}$/);
    expect(await feeds.pseudonym(two, 42)).toBe(coreCode('secret-2', 42));
    expect(await feeds.pseudonym(two, 42)).not.toBe(await feeds.pseudonym(one, 42));
    expect(await feeds.pseudonym(named, 42)).toBeNull();
    expect(await feeds.pseudonym(off, 42)).toBeNull();
    expect(await feeds.pseudonym({ id: 9, version: one.version }, 42)).toBeNull();
    records[0].pseudonymSecret = 'regenerated';
    expect(await feeds.pseudonym(one, 42)).toBeNull();
    records[1].enabled = false;
    expect(await feeds.pseudonym(two, 42)).toBeNull();
  });

  it('gives no code for the version a feed had before it left pseudonym and came back', async () => {
    const { feeds, feed, records } = setUp();
    feed(1, ScadaPersonalData.PSEUDONYM);
    const [before] = await feeds.list();
    Object.assign(records[0], { personalData: ScadaPersonalData.NAME, personalDataRevision: 1 });
    const [named] = await feeds.list();
    expect(await feeds.pseudonym(named, 42)).toBeNull();
    Object.assign(records[0], { personalData: ScadaPersonalData.PSEUDONYM, personalDataRevision: 2 });
    const [after] = await feeds.list();

    expect(after.version).not.toBe(before.version);
    expect(await feeds.pseudonym(before, 42)).toBeNull();
    expect(await feeds.pseudonym(after, 42)).toBe(coreCode('secret-1', 42));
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

  it('checks a feed for a write by reading that feed alone', async () => {
    const { feeds, feed, store } = setUp();
    feed(1, ScadaPersonalData.NAME);
    feed(2, ScadaPersonalData.PSEUDONYM);
    const [named] = await feeds.list();
    store.listEnabled.mockClear();

    expect(await feeds.current(named)).toEqual({
      id: 1,
      version: named.version,
      personalData: 'name',
      personalDataRevision: 0,
      pseudonymSecret: 'secret-1',
    });
    expect(store.listEnabled).not.toHaveBeenCalled();
  });

  it('shows no feed, gives no code and takes no write without the license, and all of it again with it', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { feeds, feed, license } = setUp();
    feed(1, ScadaPersonalData.PSEUDONYM);
    const [coded] = await feeds.list();
    const listener = jest.fn();
    feeds.watch('acme', listener);
    await feeds.refresh();

    license.check = 'unlicensed';
    expect(await feeds.list()).toEqual([]);
    expect(await feeds.current(coded)).toBeNull();
    expect(await feeds.pseudonym(coded, 42)).toBeNull();
    await feeds.refresh();
    await settled();
    expect(listener).toHaveBeenLastCalledWith([]);

    // A license that cannot be checked fails the call, so the plugin can try again, and the listeners keep what they had.
    license.check = 'unavailable';
    await expect(feeds.list()).rejects.toThrow('database away');
    await expect(feeds.current(coded)).rejects.toThrow('database away');
    await expect(feeds.pseudonym(coded, 42)).rejects.toThrow('database away');
    license.check = 'licensed';
    await feeds.refresh();
    await settled();
    license.check = 'unavailable';
    await feeds.refresh();
    await settled();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(listener).toHaveBeenLastCalledWith([coded]);

    license.check = 'licensed';
    expect(await feeds.pseudonym(coded, 42)).toBe(coreCode('secret-1', 42));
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
    expect(listener).toHaveBeenCalledWith([{ id: 1, personalData: 'off', version: expect.any(String) }]);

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
  });
});
