import { Module } from '@nestjs/common';
import { OperationalAlertsPersistenceModule } from '../database/adapters/operational-alerts/operational-alerts-persistence.module';
import { EmailPersistenceModule } from '../database/adapters/email/email-persistence.module';
import { MqttPersistenceModule } from '../database/adapters/mqtt/mqtt-persistence.module';
import { EmailModule } from '../email/email.module';
import { LicenseModule } from '../license/license.module';
import { MetricsModule } from '../metrics/metrics.module';
import { MqttModule } from '../mqtt/mqtt.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { RbacModule } from '../users-and-auth/rbac/rbac.module';
import { MqttBrokerAlertConsumer } from './consumers/mqtt-broker-alert.consumer';
import { SmtpDeliveryAlertConsumer } from './consumers/smtp-delivery-alert.consumer';
import { SsoResyncAlertConsumer } from './consumers/sso-resync-alert.consumer';
import { OperationalAlertService } from './operational-alert.service';
import { SystemAlertsController } from './system-alerts.controller';

/**
 * System alerts (ATT-1164): persistent operational errors of core integrations, sent to the people who can fix
 * them. The integrations announce their outcomes as events, which the consumers here turn into reports. The module
 * is not global and exports nothing, so plugins cannot raise or resolve alerts.
 */
@Module({
  imports: [
    OperationalAlertsPersistenceModule,
    EmailPersistenceModule,
    MqttPersistenceModule,
    EmailModule,
    LicenseModule,
    MetricsModule,
    MqttModule,
    NotificationsModule,
    SettingsModule,
    RbacModule,
  ],
  controllers: [SystemAlertsController],
  providers: [OperationalAlertService, SsoResyncAlertConsumer, SmtpDeliveryAlertConsumer, MqttBrokerAlertConsumer],
})
export class OperationalAlertsModule {}
