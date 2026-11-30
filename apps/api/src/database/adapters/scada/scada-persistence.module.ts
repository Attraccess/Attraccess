import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Resource, ScadaFeed, ScadaPluginData } from '@attraccess/database-entities';
import { SCADA_FEED_STORE } from '../../../scada/feed/scada-feed-store.port';
import { SCADA_LEADER_LOCK } from '../../../scada/feed/scada-leader-lock.port';
import { SCADA_PLUGIN_DATA_STORE } from '../../../scada/plugin-data/scada-plugin-data-store.port';
import { SCADA_SNAPSHOT_STORE } from '../../../scada/snapshot/scada-snapshot-store.port';
import { PostgresScadaLeaderLock } from './postgres-scada-leader-lock';
import { TypeOrmScadaFeedStore } from './typeorm-scada-feed.store';
import { TypeOrmScadaPluginDataStore } from './typeorm-scada-plugin-data.store';
import { TypeOrmScadaSnapshotStore } from './typeorm-scada-snapshot.store';

@Module({
  imports: [TypeOrmModule.forFeature([ScadaFeed, ScadaPluginData, Resource])],
  providers: [
    { provide: SCADA_FEED_STORE, useClass: TypeOrmScadaFeedStore },
    { provide: SCADA_SNAPSHOT_STORE, useClass: TypeOrmScadaSnapshotStore },
    { provide: SCADA_PLUGIN_DATA_STORE, useClass: TypeOrmScadaPluginDataStore },
    { provide: SCADA_LEADER_LOCK, useClass: PostgresScadaLeaderLock },
  ],
  exports: [SCADA_FEED_STORE, SCADA_SNAPSHOT_STORE, SCADA_PLUGIN_DATA_STORE, SCADA_LEADER_LOCK],
})
export class ScadaPersistenceModule {}
