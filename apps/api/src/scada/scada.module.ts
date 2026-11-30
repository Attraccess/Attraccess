import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MqttPersistenceModule } from '../database/adapters/mqtt/mqtt-persistence.module';
import { MqttModule } from '../mqtt/mqtt.module';
import { ReleaseDecisionPersistenceModule } from '../database/adapters/release-decisions/release-decision-persistence.module';
import { ScadaPersistenceModule } from '../database/adapters/scada/scada-persistence.module';
import { EncryptionModule } from '../encryption/encryption.module';
import { LicenseModule } from '../license/license.module';
import { PluginService } from '../plugin-system/plugin.service';
import { ResourceMeteringModule } from '../resources/metering/resource-metering.module';
import { SettingsModule } from '../settings/settings.module';
import { ScadaFeedController } from './config/scada-feed.controller';
import { ScadaFeedSettingsService } from './config/scada-feed-settings.service';
import { ScadaServerEditGuard } from './config/scada-server-edit-guard';
import { ScadaChangeListener } from './feed/scada-change.listener';
import { ScadaFeedManager } from './feed/scada-feed.manager';
import {
  publishingPluginNames,
  SCADA_ACTIVE_PLUGINS,
  type ScadaActivePlugins,
} from './plugin-data/scada-active-plugins';
import { ScadaPluginFeeds } from './plugin-data/scada-plugin-feeds';
import { ScadaSnapshotService } from './snapshot/scada-snapshot.service';

/** Refused and license-blocked plugins contribute nothing. */
const activePlugins: ScadaActivePlugins = {
  names: () => publishingPluginNames(PluginService.getPlugins(), PluginService.licenseBlockedPluginNames()),
};

/** The Sparkplug B edge node: one feed per MQTT server that has it switched on. */
@Module({
  imports: [
    ConfigModule,
    EncryptionModule,
    LicenseModule,
    MqttModule,
    MqttPersistenceModule,
    ReleaseDecisionPersistenceModule,
    ResourceMeteringModule,
    ScadaPersistenceModule,
    SettingsModule,
  ],
  controllers: [ScadaFeedController],
  providers: [
    ScadaSnapshotService,
    ScadaPluginFeeds,
    ScadaFeedManager,
    ScadaChangeListener,
    ScadaFeedSettingsService,
    ScadaServerEditGuard,
    { provide: SCADA_ACTIVE_PLUGINS, useValue: activePlugins },
  ],
})
export class ScadaModule {}
