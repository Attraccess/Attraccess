import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MqttPersistenceModule } from '../database/adapters/mqtt/mqtt-persistence.module';
import { ReleaseDecisionPersistenceModule } from '../database/adapters/release-decisions/release-decision-persistence.module';
import { ScadaPersistenceModule } from '../database/adapters/scada/scada-persistence.module';
import { EncryptionModule } from '../encryption/encryption.module';
import { LicenseModule } from '../license/license.module';
import { PluginService } from '../plugin-system/plugin.service';
import { ResourceMeteringModule } from '../resources/metering/resource-metering.module';
import { SettingsModule } from '../settings/settings.module';
import { ScadaFeedController } from './config/scada-feed.controller';
import { ScadaFeedSettingsService } from './config/scada-feed-settings.service';
import { ScadaChangeListener } from './feed/scada-change.listener';
import { ScadaFeedManager } from './feed/scada-feed.manager';
import { SCADA_ACTIVE_PLUGINS, type ScadaActivePlugins } from './plugin-data/scada-active-plugins';
import { ScadaSnapshotService } from './snapshot/scada-snapshot.service';

/** The plugins the startup lets run: refused and license-blocked ones contribute nothing. */
const activePlugins: ScadaActivePlugins = {
  names() {
    const blocked = PluginService.licenseBlockedPluginNames();
    return new Set(
      PluginService.getPlugins()
        .map((plugin) => plugin.name)
        .filter((name) => !blocked.has(name)),
    );
  },
};

/** The Sparkplug B edge node: one feed per MQTT server that has it switched on. */
@Module({
  imports: [
    ConfigModule,
    EncryptionModule,
    LicenseModule,
    MqttPersistenceModule,
    ReleaseDecisionPersistenceModule,
    ResourceMeteringModule,
    ScadaPersistenceModule,
    SettingsModule,
  ],
  controllers: [ScadaFeedController],
  providers: [
    ScadaSnapshotService,
    ScadaFeedManager,
    ScadaChangeListener,
    ScadaFeedSettingsService,
    { provide: SCADA_ACTIVE_PLUGINS, useValue: activePlugins },
  ],
})
export class ScadaModule {}
