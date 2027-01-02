import { Module } from '@nestjs/common';
import { BillingModule } from '../../billing/billing.module';
import { MeteringPersistenceModule } from '../../database/adapters/metering/metering-persistence.module';
import { ResourceFlowsModule } from '../flows/resource-flows.module';
import { ResourceTransactionsModule } from '../../database/resource-transactions.module';
import { ResourceMeteringService } from './resource-metering.service';
import { ResourceMeteringFlowsBridge } from './resource-metering-flows.bridge';
import { MeterPrices } from './meter-prices';
import { MeterRemoval } from './meter-removal';
import { LicenseModule } from '../../license/license.module';

@Module({
  imports: [ResourceTransactionsModule, MeteringPersistenceModule, ResourceFlowsModule, BillingModule, LicenseModule],
  providers: [ResourceMeteringService, MeterPrices, MeterRemoval, ResourceMeteringFlowsBridge],
  exports: [ResourceMeteringService, MeterPrices, MeterRemoval],
})
export class ResourceMeteringModule {}
