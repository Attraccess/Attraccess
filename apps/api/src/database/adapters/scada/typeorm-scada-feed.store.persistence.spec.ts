import { MqttServer, ScadaFeed } from '@attraccess/database-entities';
import { ScadaPersonalData } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { defaultFeedSettings } from '../../../scada/config/scada-feed-defaults';
import { feedVersion } from '../../../scada/snapshot/person';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmScadaFeedStore } from './typeorm-scada-feed.store';

describe('TypeOrmScadaFeedStore on real PostgreSQL', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource();
  });

  afterEach(() => closeTestDataSource(source));

  it('never returns to an earlier feed version when the personal data setting returns to an earlier one', async () => {
    const store = new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed));
    const { id } = await source.getRepository(MqttServer).save({ name: 'Broker', host: 'broker.invalid', port: 1883 });
    const save = (personalData: ScadaPersonalData, edgeNodeId = 'node') =>
      store.saveSettings(id, { ...defaultFeedSettings(edgeNodeId), personalData }, 'secret');
    const { NAME, OFF, PSEUDONYM } = ScadaPersonalData;

    const versions: string[] = [];
    for (const setting of [NAME, OFF, NAME, PSEUDONYM, NAME, PSEUDONYM, OFF, PSEUDONYM]) {
      versions.push(feedVersion('secret', await save(setting)));
    }
    expect(new Set(versions).size).toBe(versions.length);

    // A save that leaves the setting as it is keeps the version, so values plugins wrote for it still count.
    expect(feedVersion('secret', await save(PSEUDONYM, 'renamed'))).toBe(versions.at(-1));
    const stored = await store.find(id);
    expect(stored && feedVersion('secret', stored)).toBe(versions.at(-1));
  });

  it('gives a feed switched off and on again a version it never had', async () => {
    const store = new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed));
    const { id } = await source.getRepository(MqttServer).save({ name: 'Broker', host: 'broker.invalid', port: 1883 });
    const save = async (enabled: boolean) =>
      feedVersion(
        'secret',
        await store.saveSettings(
          id,
          { ...defaultFeedSettings('node'), enabled, personalData: ScadaPersonalData.NAME },
          'secret',
        ),
      );

    const versions = [await save(true), await save(false), await save(true)];
    expect(new Set(versions).size).toBe(3);
    expect(await save(true)).toBe(versions[2]);
  });
});
