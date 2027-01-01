import { Module } from '@nestjs/common';
import { ResourceIntroductionsService } from './resouceIntroductions.service';
import { ResourceIntroductionsController } from './resourceIntroductions.controller';
import { UserIntroductionsController } from './userIntroductions.controller';
import { UserResourceAccessController } from './userResourceAccess.controller';
import { UserResourceAccessService } from './userResourceAccess.service';
import { ResourceGroupsCoreModule } from '../groups/resourceGroupsCore.module';
import { RbacModule } from '../../users-and-auth/rbac/rbac.module';
import { ResourceIntroducersModule } from '../introducers/resourceIntroducers.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { ResourceRetrainingModule } from '../retraining/resourceRetraining.module';
import { IntroductionsPersistenceModule } from '../../database/adapters/resources/introductions-persistence.module';
import { ResourceListVisibilityModule } from '../visibility/resource-list-visibility.module';

@Module({
  imports: [
    ResourceListVisibilityModule,
    IntroductionsPersistenceModule,
    ResourceIntroducersModule,
    NotificationsModule,
    ResourceRetrainingModule,
    ResourceGroupsCoreModule,
    RbacModule,
  ],
  controllers: [ResourceIntroductionsController, UserIntroductionsController, UserResourceAccessController],
  providers: [ResourceIntroductionsService, UserResourceAccessService],
  exports: [ResourceIntroductionsService],
})
export class ResourceIntroductionsModule {}
