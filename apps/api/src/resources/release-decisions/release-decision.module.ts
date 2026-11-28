import { Global, Module } from '@nestjs/common';
import { ReleaseDecisionPersistenceModule } from '../../database/adapters/release-decisions/release-decision-persistence.module';
import { ReleaseDecisionService } from './release-decision.service';

/** Global: every entry point of an attempt (web, readers, plugin readers, supervision) reports to the one counter. */
@Global()
@Module({
  imports: [ReleaseDecisionPersistenceModule],
  providers: [ReleaseDecisionService],
  exports: [ReleaseDecisionService, ReleaseDecisionPersistenceModule],
})
export class ReleaseDecisionModule {}
