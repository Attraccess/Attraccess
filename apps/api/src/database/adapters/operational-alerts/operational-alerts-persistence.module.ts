import { Module } from '@nestjs/common';
import { OPERATIONAL_ALERT_STORE } from '../../../operational-alerts/operational-alert-store.port';
import { TypeOrmOperationalAlertStore } from './typeorm-operational-alert.store';

@Module({
  providers: [{ provide: OPERATIONAL_ALERT_STORE, useClass: TypeOrmOperationalAlertStore }],
  exports: [OPERATIONAL_ALERT_STORE],
})
export class OperationalAlertsPersistenceModule {}
