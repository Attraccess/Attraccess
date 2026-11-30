import { MqttServer, ReleaseDecisionCounter, ScadaFeed, ScadaPluginData } from '@attraccess/database-entities';
import { ReleaseOutcome, ScadaPersonalData, type ScadaCategories } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';

export async function migrationScadaSeeds(
  dataSource: DataSource,
  seedTag: string,
  resource: { id: number },
): Promise<void> {
  const server = await dataSource
    .getRepository(MqttServer)
    .save({ name: `scada-${seedTag}`, host: 'broker.invalid', port: 1883 });
  await dataSource.getRepository(ScadaFeed).save({
    mqttServerId: server.id,
    enabled: false,
    groupId: 'Attraccess',
    edgeNodeId: seedTag,
    categories: {} as ScadaCategories,
    pluginCategories: {},
    personalData: ScadaPersonalData.OFF,
    pseudonymSecret: 'encrypted',
  });
  await dataSource.getRepository(ReleaseDecisionCounter).save({
    resourceId: resource.id,
    outcome: ReleaseOutcome.GRANTED,
    reason: '',
    count: '1',
    lastAt: new Date(),
  });
  await dataSource.getRepository(ScadaPluginData).save({
    pluginName: 'acme',
    targetKey: `resource:${resource.id}`,
    resourceId: resource.id,
    metrics: [],
    values: {},
  });
}
