import { Global, Module } from '@nestjs/common';
import { OperationalAlertsPersistenceModule } from '../database/adapters/operational-alerts/operational-alerts-persistence.module';
import { EmailPersistenceModule } from '../database/adapters/email/email-persistence.module';
import { MqttPersistenceModule } from '../database/adapters/mqtt/mqtt-persistence.module';
import { EmailModule } from '../email/email.module';
import { MetricsModule } from '../metrics/metrics.module';
import { MqttModule } from '../mqtt/mqtt.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { RbacModule } from '../users-and-auth/rbac/rbac.module';
import { MqttBrokerAlertConsumer } from './consumers/mqtt-broker-alert.consumer';
import { SmtpDeliveryAlertConsumer } from './consumers/smtp-delivery-alert.consumer';
import { SsoResyncAlertConsumer } from './consumers/sso-resync-alert.consumer';
import { OperationalAlertService } from './operational-alert.service';
import { OPERATIONAL_ALERTS } from './operational-alert.types';
import { SystemAlertsController } from './system-alerts.controller';

/**
 * System alerts (ATT-1164): persistent operational errors of core integrations, sent to the people who can fix
 * them. Core code injects `OPERATIONAL_ALERTS`; the plugin host does not expose it.
 */
@Global()
@Module({
  imports: [
    OperationalAlertsPersistenceModule,
    EmailPersistenceModule,
    MqttPersistenceModule,
    EmailModule,
    MetricsModule,
    MqttModule,
    NotificationsModule,
    SettingsModule,
    RbacModule,
  ],
  controllers: [SystemAlertsController],
  providers: [
    OperationalAlertService,
    { provide: OPERATIONAL_ALERTS, useExisting: OperationalAlertService },
    SsoResyncAlertConsumer,
    SmtpDeliveryAlertConsumer,
    MqttBrokerAlertConsumer,
  ],
  exports: [OPERATIONAL_ALERTS],
})
export class OperationalAlertsModule {}
