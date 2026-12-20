import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationPreference } from '@attraccess/database-entities';
import { NOTIFICATION_PREFERENCE_STORE } from '../../../notifications/notification-preference-store.port';
import { USER_NOTIFICATION_STORE } from '../../../notifications/centre/user-notification-store.port';
import { TypeOrmNotificationPreferenceStore } from './typeorm-notification-preference-store';
import { TypeOrmUserNotificationStore } from './typeorm-user-notification.store';

@Module({
  imports: [TypeOrmModule.forFeature([NotificationPreference])],
  providers: [
    { provide: NOTIFICATION_PREFERENCE_STORE, useClass: TypeOrmNotificationPreferenceStore },
    { provide: USER_NOTIFICATION_STORE, useClass: TypeOrmUserNotificationStore },
  ],
  exports: [NOTIFICATION_PREFERENCE_STORE, USER_NOTIFICATION_STORE],
})
export class NotificationsPersistenceModule {}
