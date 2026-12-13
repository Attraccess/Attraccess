import { Module } from '@nestjs/common';
import { IntroductionsPersistenceModule } from '../../database/adapters/resources/introductions-persistence.module';
import { ResourceIntroductionsModule } from '../introductions/resourceIntroductions.module';
import { ResourceIntroducersModule } from '../introducers/resourceIntroducers.module';
import { ResourceGroupsModule } from '../groups/resourceGroups.module';
import { ResourceRetrainingModule } from '../retraining/resourceRetraining.module';
import { RbacModule } from '../../users-and-auth/rbac/rbac.module';
import { LiveTopicsModule } from '../../live-updates/live-topics.module';
import { MassIntroductionController } from './mass-introduction.controller';
import { MassIntroductionService } from './mass-introduction.service';
import { MassIntroductionLiveService } from './mass-introduction-live.service';
import { MassIntroductionLiveTopicsProvider } from './mass-introduction-live-topics.provider';

/**
 * Mass introductions (ATT-1151): an introducer opens a 15-minute QR code (and optionally a reader
 * scan screen); everyone who joins is introduced to the resource or group on their behalf.
 */
@Module({
  imports: [
    IntroductionsPersistenceModule,
    ResourceIntroductionsModule,
    ResourceIntroducersModule,
    ResourceGroupsModule,
    ResourceRetrainingModule,
    RbacModule,
    LiveTopicsModule,
  ],
  controllers: [MassIntroductionController],
  providers: [MassIntroductionService, MassIntroductionLiveService, MassIntroductionLiveTopicsProvider],
  exports: [MassIntroductionService],
})
export class MassIntroductionModule {}
