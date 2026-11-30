import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Resource, ScadaPluginData } from '@attraccess/database-entities';
import type { ScadaMetricValue, ScadaPluginDataRecord } from '@attraccess/application-models';
import { In, IsNull, Repository } from 'typeorm';
import type {
  ScadaPluginDataStore,
  ScadaPluginDataTarget,
  ScadaPluginFeedRef,
  ScadaPluginFeedSeen,
} from '../../../scada/plugin-data/scada-plugin-data-store.port';

const targetKey = ({ resourceId, deviceKey }: ScadaPluginDataTarget): string =>
  resourceId === null ? `device:${deviceKey}` : `resource:${resourceId}`;

function toRecord(row: ScadaPluginData): ScadaPluginDataRecord {
  return {
    pluginName: row.pluginName,
    resourceId: row.resourceId,
    deviceKey: row.deviceKey,
    metrics: row.metrics,
    values: row.values,
    feedValues: row.feedValues,
  };
}

@Injectable()
export class TypeOrmScadaPluginDataStore implements ScadaPluginDataStore {
  constructor(
    @InjectRepository(ScadaPluginData) private readonly data: Repository<ScadaPluginData>,
    @InjectRepository(Resource) private readonly resources: Repository<Resource>,
  ) {}

  async list(
    filter: { resourceIds?: number[]; devicesOnly?: boolean; pluginName?: string } = {},
  ): Promise<ScadaPluginDataRecord[]> {
    if (filter.resourceIds && filter.resourceIds.length === 0) return [];
    const where = {
      ...(filter.resourceIds ? { resourceId: In(filter.resourceIds) } : {}),
      ...(filter.devicesOnly ? { resourceId: IsNull() } : {}),
      ...(filter.pluginName === undefined ? {} : { pluginName: filter.pluginName }),
    };
    const rows = await this.data.find({ where, order: { pluginName: 'ASC', targetKey: 'ASC' } });
    return rows.map(toRecord);
  }

  async find(pluginName: string, target: ScadaPluginDataTarget): Promise<ScadaPluginDataRecord | null> {
    const row = await this.data.findOneBy({ pluginName, targetKey: targetKey(target) });
    return row ? toRecord(row) : null;
  }

  countTargets(pluginName: string): Promise<number> {
    return this.data.countBy({ pluginName });
  }

  async save(record: ScadaPluginDataRecord): Promise<boolean> {
    if (record.resourceId !== null && !(await this.resourceExists(record.resourceId))) return false;
    await this.data.upsert({ ...record, targetKey: targetKey(record) }, ['pluginName', 'targetKey']);
    return true;
  }

  async mergeValues(
    pluginName: string,
    target: ScadaPluginDataTarget,
    values: Record<string, ScadaMetricValue>,
  ): Promise<void> {
    await this.data.query(
      `UPDATE "scada_plugin_data" SET "values" = "values" || $3::jsonb, "updatedAt" = now()
       WHERE "pluginName" = $1 AND "targetKey" = $2`,
      [pluginName, targetKey(target), JSON.stringify(values)],
    );
  }

  async mergeFeedValues(
    pluginName: string,
    target: ScadaPluginDataTarget,
    feed: ScadaPluginFeedSeen,
    values: Record<string, ScadaMetricValue>,
  ): Promise<void> {
    // Values of an earlier version of the feed are dropped, not merged: they were written for another setting. A
    // write that was checked against the feed before it changed or was deleted lands nowhere.
    await this.data.query(
      `UPDATE "scada_plugin_data"
       SET "feedValues" = "feedValues" || jsonb_build_object($3::text, jsonb_build_object(
             'version', $4::text,
             'values', CASE WHEN "feedValues" -> $3::text ->> 'version' = $4::text
                            THEN "feedValues" -> $3::text -> 'values' ELSE '{}'::jsonb END || $5::jsonb)),
           "updatedAt" = now()
       WHERE "pluginName" = $1 AND "targetKey" = $2
         AND EXISTS (
           SELECT 1 FROM "scada_feed" AS "feed"
           WHERE "feed"."mqttServerId" = $6::int AND "feed"."enabled" AND "feed"."personalData" <> 'off'
             AND "feed"."personalDataRevision" = $7::int AND "feed"."pseudonymSecret" = $8::text)`,
      [
        pluginName,
        targetKey(target),
        String(feed.id),
        feed.version,
        JSON.stringify(values),
        feed.id,
        feed.personalDataRevision,
        feed.pseudonymSecret,
      ],
    );
  }

  async deleteFeedValuesOf(feed: ScadaPluginFeedRef): Promise<void> {
    await this.data.query(
      `UPDATE "scada_plugin_data" SET "feedValues" = "feedValues" - $1::text, "updatedAt" = now()
       WHERE "feedValues" ? $1::text AND "feedValues" -> $1::text ->> 'version' IS DISTINCT FROM $2::text`,
      [String(feed.id), feed.version],
    );
  }

  async deleteFeedValuesOfDeletedServer(mqttServerId: number): Promise<void> {
    // The server check does not depend on the row, so PostgreSQL skips the scan while the server exists.
    await this.data.query(
      `UPDATE "scada_plugin_data" SET "feedValues" = "feedValues" - $1::text, "updatedAt" = now()
       WHERE "feedValues" ? $1::text AND NOT EXISTS (SELECT 1 FROM "mqtt_server" WHERE "id" = $2::int)`,
      [String(mqttServerId), mqttServerId],
    );
  }

  async deleteFeedValuesWithoutFeed(): Promise<void> {
    await this.data.query(
      `UPDATE "scada_plugin_data" AS "data"
       SET "feedValues" = (
             SELECT COALESCE(jsonb_object_agg("entry"."key", "entry"."value"), '{}'::jsonb)
             FROM jsonb_each("data"."feedValues") AS "entry"
             WHERE "entry"."key" IN (SELECT "mqttServerId"::text FROM "scada_feed"))
       WHERE EXISTS (
         SELECT 1 FROM jsonb_object_keys("data"."feedValues") AS "feedId"
         WHERE "feedId" NOT IN (SELECT "mqttServerId"::text FROM "scada_feed"))`,
    );
  }

  resourceExists(resourceId: number): Promise<boolean> {
    return this.resources.existsBy({ id: resourceId });
  }

  async contributors(): Promise<{ pluginName: string; hasPersonalMetrics: boolean }[]> {
    return this.data.query(
      `SELECT "pluginName", bool_or("metrics" @> '[{"personal": true}]') AS "hasPersonalMetrics"
       FROM "scada_plugin_data" GROUP BY "pluginName" ORDER BY "pluginName"`,
    );
  }

  async delete(pluginName: string, target: ScadaPluginDataTarget): Promise<boolean> {
    const result = await this.data.delete({ pluginName, targetKey: targetKey(target) });
    return (result.affected ?? 0) > 0;
  }

  async deleteAllOfPlugin(pluginName: string): Promise<void> {
    await this.data.delete({ pluginName });
  }

  async deleteAllOfResource(resourceId: number): Promise<void> {
    await this.data.delete({ resourceId });
  }
}
