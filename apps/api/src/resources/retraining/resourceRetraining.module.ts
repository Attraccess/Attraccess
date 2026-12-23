import { Module } from '@nestjs/common';
import { ResourceGroupsCoreModule } from '../groups/resourceGroupsCore.module';
import { EmailModule } from '../../email/email.module';
import { IntroductionsPersistenceModule } from '../../database/adapters/resources/introductions-persistence.module';
import { ResourceRetrainingService } from './resourceRetraining.service';
import { ResourceIntroducersModule } from '../introducers/resourceIntroducers.module';
import { RbacModule } from '../../users-and-auth/rbac/rbac.module';

@Module({
  imports: [
    IntroductionsPersistenceModule,
    ResourceGroupsCoreModule,
    ResourceIntroducersModule,
    RbacModule,
    EmailModule,
  ],
  providers: [ResourceRetrainingService],
  exports: [ResourceRetrainingService],
})
export class ResourceRetrainingModule {}
