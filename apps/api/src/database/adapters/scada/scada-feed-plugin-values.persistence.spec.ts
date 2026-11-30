import { MqttServer, Resource, ScadaFeed, ScadaPluginData } from '@attraccess/database-entities';
import { ScadaPersonalData } from '@attraccess/application-models';
import type { PluginScadaContext, PluginScadaFeed } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { DataSource } from 'typeorm';
import { SYSTEM_AUDIT_ACTOR } from '../../../audit/recorder/audit-event';
import { defaultFeedSettings } from '../../../scada/config/scada-feed-defaults';
import { ScadaFeedSettingsService } from '../../../scada/config/scada-feed-settings.service';
import { createPluginScadaContext } from '../../../scada/plugin-data/plugin-scada-context';
import { ScadaPluginFeeds } from '../../../scada/plugin-data/scada-plugin-feeds';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmMqttServerStore } from '../mqtt/typeorm-mqtt-server.store';
import { TypeOrmScadaFeedStore } from './typeorm-scada-feed.store';
import { TypeOrmScadaPluginDataStore } from './typeorm-scada-plugin-data.store';

/** What a plugin wrote for a feed goes as soon as the feed's version changes, and an old version is never reused. */
describe('Personal plugin values of a SCADA feed on real PostgreSQL', () => {
  let source: DataSource;
  let serverId: number;
  let service: ScadaFeedSettingsService;
  let pluginFeeds: ScadaPluginFeeds;
  let scada: PluginScadaContext;
  let pluginData: TypeOrmScadaPluginDataStore;
  const target = { deviceKey: 'badge' };

  beforeEach(async () => {
    source = await createTestDataSource();
    // Stands for the EncryptionService: a stored secret is `enc:<secret>`.
    const encryption = {
      encrypt: (value: string) => `enc:${value}`,
      decrypt: (value: string) => value.replace(/^enc:/, ''),
    } as never;
    const feeds = new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed));
    pluginData = new TypeOrmScadaPluginDataStore(source.getRepository(ScadaPluginData), source.getRepository(Resource));
    pluginFeeds = new ScadaPluginFeeds(feeds, encryption, { verifyLicense: async () => ({}) } as never);
    service = new ScadaFeedSettingsService(
      feeds,
      new TypeOrmMqttServerStore(source.getRepository(MqttServer)),
      pluginData,
      { record: async () => undefined } as never,
      encryption,
      { getUrl: async () => 'https://attraccess.example' } as never,
      { configChanged: async () => undefined } as never,
    );
    scada = createPluginScadaContext('acme', () => ({
      store: pluginData,
      events: new EventEmitter2(),
      feeds: pluginFeeds,
    }));
    serverId = (await source.getRepository(MqttServer).save({ name: 'Broker', host: 'broker.invalid', port: 1883 })).id;
    await scada.define({
      target,
      metrics: [{ name: 'Holder', type: 'String', personal: true, description: { en: 'Holder', de: 'Inhaber' } }],
    });
  });

  afterEach(() => closeTestDataSource(source));

  const update = (changes: { enabled?: boolean; personalData?: ScadaPersonalData; edgeNodeId?: string }) =>
    service.update(
      serverId,
      { ...defaultFeedSettings('node'), enabled: true, personalData: ScadaPersonalData.NAME, ...changes } as never,
      SYSTEM_AUDIT_ACTOR,
    );
  const theFeed = async (): Promise<PluginScadaFeed> => (await pluginFeeds.list())[0];
  const stored = async () => (await pluginData.find('acme', { resourceId: null, deviceKey: 'badge' }))?.feedValues;

  it('still audits and restarts a saved change when the cleanup of old values fails', async () => {
    const record = jest.fn(async () => undefined);
    const configChanged = jest.fn(async () => undefined);
    const failing = Object.assign(Object.create(pluginData), {
      deleteFeedValuesOf: async () => {
        throw new Error('lock timeout');
      },
    });
    const encryption = { encrypt: (v: string) => `enc:${v}`, decrypt: (v: string) => v.replace(/^enc:/, '') };
    const withFailingCleanup = new ScadaFeedSettingsService(
      new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed)),
      new TypeOrmMqttServerStore(source.getRepository(MqttServer)),
      failing,
      { record } as never,
      encryption as never,
      { getUrl: async () => 'https://attraccess.example' } as never,
      { configChanged } as never,
    );
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await withFailingCleanup.update(
      serverId,
      { ...defaultFeedSettings('node'), enabled: true, personalData: ScadaPersonalData.NAME } as never,
      SYSTEM_AUDIT_ACTOR,
    );
    await withFailingCleanup.regeneratePseudonymSecret(serverId, SYSTEM_AUDIT_ACTOR);

    expect(record).toHaveBeenCalledTimes(2);
    expect(configChanged).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('lock timeout'));
    warn.mockRestore();
  });

  it('gives a feed switched off and on again a new version, and drops what was written before', async () => {
    await update({});
    const named = await theFeed();
    await scada.setPersonal(named, target, { Holder: 'Ada Lovelace' });
    expect(await stored()).toEqual({ [serverId]: { version: named.version, values: { Holder: 'Ada Lovelace' } } });

    await update({ enabled: false });
    expect(await stored()).toEqual({});
    await update({ enabled: true });

    const again = await theFeed();
    expect(again).toMatchObject({ id: serverId, personalData: ScadaPersonalData.NAME });
    expect(again.version).not.toBe(named.version);
    // A plugin that still holds the feed of before writes nothing.
    await scada.setPersonal(named, target, { Holder: 'Ada Lovelace' });
    expect(await stored()).toEqual({});
  });

  it('drops what was written when the setting changes or the pseudonyms are regenerated, not on other saves', async () => {
    await update({ personalData: ScadaPersonalData.PSEUDONYM });
    let feed = await theFeed();
    await scada.setPersonal(feed, target, { Holder: (await scada.pseudonym(feed, 7)) ?? '' });

    await update({ personalData: ScadaPersonalData.PSEUDONYM, edgeNodeId: 'renamed' });
    expect((await theFeed()).version).toBe(feed.version);
    expect(Object.keys((await stored()) ?? {})).toEqual([String(serverId)]);

    await service.regeneratePseudonymSecret(serverId, SYSTEM_AUDIT_ACTOR);
    expect(await stored()).toEqual({});
    expect(await scada.pseudonym(feed, 7)).toBeNull();

    feed = await theFeed();
    await scada.setPersonal(feed, target, { Holder: (await scada.pseudonym(feed, 7)) ?? '' });
    await update({ personalData: ScadaPersonalData.NAME, edgeNodeId: 'renamed' });
    expect(await stored()).toEqual({});
  });
});
