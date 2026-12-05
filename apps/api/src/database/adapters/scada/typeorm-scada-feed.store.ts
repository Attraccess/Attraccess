import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ScadaFeed } from '@attraccess/database-entities';
import type { ScadaFeedRecord, ScadaFeedSettings, ScadaFeedStatusRecord } from '@attraccess/application-models';
import { Repository } from 'typeorm';
import type { ScadaFeedStore } from '../../../scada/feed/scada-feed-store.port';

function toRecord(row: ScadaFeed): ScadaFeedRecord {
  return {
    mqttServerId: row.mqttServerId,
    enabled: row.enabled,
    groupId: row.groupId,
    edgeNodeId: row.edgeNodeId,
    primaryHostId: row.primaryHostId,
    categories: row.categories,
    pluginCategories: row.pluginCategories,
    personalData: row.personalData,
    personalDataRevision: row.personalDataRevision,
    publishValuesAfterBirth: row.publishValuesAfterBirth,
    pseudonymSecret: row.pseudonymSecret,
    bdSeq: row.bdSeq,
    revision: row.revision,
    status: row.status,
  };
}

/** One statement, so two instances taking over at once never use the same number. */
const NEXT_BD_SEQ = `
  WITH "next" AS (
    UPDATE "scada_feed" SET "bdSeq" = ("bdSeq" + 1) % 256 WHERE "mqttServerId" = $1 RETURNING "bdSeq")
  SELECT "bdSeq" FROM "next"`;

@Injectable()
export class TypeOrmScadaFeedStore implements ScadaFeedStore {
  constructor(@InjectRepository(ScadaFeed) private readonly feeds: Repository<ScadaFeed>) {}

  async find(mqttServerId: number): Promise<ScadaFeedRecord | null> {
    const row = await this.feeds.findOneBy({ mqttServerId });
    return row ? toRecord(row) : null;
  }

  async listEnabled(): Promise<ScadaFeedRecord[]> {
    return (await this.feeds.find({ where: { enabled: true }, order: { mqttServerId: 'ASC' } })).map(toRecord);
  }

  async saveSettings(mqttServerId: number, settings: ScadaFeedSettings, newSecret: string): Promise<ScadaFeedRecord> {
    // The first save creates the row; the secret of an existing feed stays.
    await this.feeds
      .createQueryBuilder()
      .insert()
      .values({ mqttServerId, ...settings, pseudonymSecret: newSecret })
      .orIgnore()
      .execute();
    await this.feeds
      .createQueryBuilder()
      .update()
      .set({
        ...settings,
        revision: () => '"revision" + 1',
        // PostgreSQL reads the row as it was before this update, so this compares the old settings with the new ones.
        // Switching the feed off and on counts too: plugins could not write for it meanwhile.
        personalDataRevision: () =>
          '"personalDataRevision" + CASE WHEN "personalData" = :nextPersonalData AND "enabled" = :nextEnabled ' +
          'THEN 0 ELSE 1 END',
      })
      .where({ mqttServerId })
      .setParameters({ nextPersonalData: settings.personalData, nextEnabled: settings.enabled })
      .execute();
    return toRecord(await this.feeds.findOneByOrFail({ mqttServerId }));
  }

  async setPseudonymSecret(mqttServerId: number, secret: string): Promise<void> {
    await this.feeds
      .createQueryBuilder()
      .update()
      .set({ pseudonymSecret: secret, revision: () => '"revision" + 1' })
      .where({ mqttServerId })
      .execute();
  }

  async nextBdSeq(mqttServerId: number): Promise<number> {
    const rows: { bdSeq: number }[] = await this.feeds.query(NEXT_BD_SEQ, [mqttServerId]);
    if (!rows.length) throw new Error(`MQTT server ${mqttServerId} has no SCADA feed`);
    return rows[0].bdSeq;
  }

  async writeStatus(mqttServerId: number, status: ScadaFeedStatusRecord): Promise<void> {
    await this.feeds.update({ mqttServerId }, { status });
  }
}
