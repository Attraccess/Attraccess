import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReleaseDecisionCounter } from '@attraccess/database-entities';
import { RELEASE_DECISION_STORE } from '../../../resources/release-decisions/release-decision-store.port';
import { TypeOrmReleaseDecisionStore } from './typeorm-release-decision.store';

@Module({
  imports: [TypeOrmModule.forFeature([ReleaseDecisionCounter])],
  providers: [{ provide: RELEASE_DECISION_STORE, useClass: TypeOrmReleaseDecisionStore }],
  exports: [RELEASE_DECISION_STORE],
})
export class ReleaseDecisionPersistenceModule {}
