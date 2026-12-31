import {
  EndedDespiteDevice,
  FailedSessionEndAction,
  ResourceType,
  type UsageSession,
  type UsageSessionUser,
} from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { isIpadLockReason } from '../../../companion/ipad';
import { isSafeToRetry } from '../../../database/persistence-errors';
import type { TransactionScope } from '../../../database/unit-of-work';
import { createTranslator } from '../../../i18n/translate';
import { LicenseService } from '../../../license/license.service';
import type { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';
import type { FailedFlowStep } from '../../flows/execution/flow-execution.types';
import { isMaintenanceLicensed } from '../../maintenances/maintenance-license';
import { MaintenanceRequestService } from '../../maintenances/maintenance-request.service';
import { ResourceMaintenanceService } from '../../maintenances/maintenance.service';
import { RESOURCE_USAGE_LOG_CONTEXT } from '../lifecycle/usage-lifecycle';
import * as de from './failed-session-end.de.json';
import * as en from './failed-session-end.en.json';
import { IpadStopLocks } from './ipad-stop-locks';
import { SESSION_END_FAILURE_STORE, type SessionEndFailureStore } from './session-end-failure-store.port';

const t = createTranslator({ en, de });

/** The second failed try of a session is handled by the setting of its machine. */
const TRIES_BEFORE_ACTION = 2;

/** How a session ends although its device did not do its part. */
export type EndDespiteDevicePlan =
  'forced' | FailedSessionEndAction.START_MAINTENANCE | FailedSessionEndAction.REQUEST_MAINTENANCE | 'request-failed';

/** The maintenance request could not be filed; the end is written again without it. */
class MaintenanceRequestFilingError extends Error {
  constructor(cause: unknown) {
    super('The maintenance request could not be filed', { cause });
  }
}

/** Counts the tries to end a session that failed on a device, and decides what the second one does. */
@Injectable()
export class FailedSessionEnds {
  private readonly logger = new Logger(RESOURCE_USAGE_LOG_CONTEXT);

  constructor(
    @Inject(SESSION_END_FAILURE_STORE) private readonly failures: SessionEndFailureStore,
    private readonly license: LicenseService,
    private readonly maintenances: ResourceMaintenanceService,
    private readonly requests: MaintenanceRequestService,
    private readonly ipadLocks: IpadStopLocks,
  ) {}

  /** How the session ends although this try failed; `null` when nothing failed or it keeps running. */
  async planEnd(
    session: UsageSession,
    force: boolean,
    failure: ExternalEffectFailureError | null,
  ): Promise<EndDespiteDevicePlan | null> {
    if (!failure) return null;
    if (force) return 'forced';
    const action = session.resource?.failedSessionEndAction ?? FailedSessionEndAction.REQUEST_MAINTENANCE;
    if (session.resource?.type !== ResourceType.Machine || action === FailedSessionEndAction.KEEP_RUNNING) return null;
    const failedEnds = (await this.failures.countFailedEnds(session.id)) + 1;
    if (failedEnds < TRIES_BEFORE_ACTION || !(await isMaintenanceLicensed(this.license))) return null;
    // An unlocked iPad cannot be locked without its app: a session that ended by itself would leave it open to everybody.
    if (isIpadLockReason(failure.failure.reason?.code)) return null;
    if ((await this.ipadLocks.find(session.resourceId)).length > 0) return null;
    return action;
  }

  /**
   * The iPads that the failed flow would still have locked are locked with the forced end `sessionChangeId`. Only for
   * the last session of the machine: until then its iPads stay open for whoever still uses it.
   */
  lockUnreachedIpads(
    resourceId: number,
    failedSteps: readonly FailedFlowStep[],
    sessionChangeId: string,
  ): Promise<void> {
    return this.ipadLocks.lockUnreached(resourceId, failedSteps, sessionChangeId);
  }

  recordFailedEnd(usageId: number, scope?: TransactionScope): Promise<void> {
    return this.failures.recordFailedEnd(usageId, scope);
  }

  /**
   * Writes the end of the session with `write`, which carries out the plan in its transaction. A maintenance request
   * that cannot be filed does not keep the session running: the end is written again without it.
   */
  async writeEnd<T>(
    resourceId: number,
    plan: EndDespiteDevicePlan | null,
    write: (plan: EndDespiteDevicePlan | null) => Promise<T>,
  ): Promise<T> {
    try {
      return await write(plan);
    } catch (error) {
      if (!(error instanceof MaintenanceRequestFilingError)) throw error;
      this.logger.error(
        `Session on resource ${resourceId} ends after a failed device, but the maintenance request could not be filed`,
        error.cause instanceof Error ? error.cause.stack : String(error.cause),
      );
      return write('request-failed');
    }
  }

  /**
   * Starts or requests the maintenance of the plan, in the transaction that ends the session. `person` is who ended
   * it, whose language the text uses; without `isCreator` (the system or a flow ended it) nobody is named as creator.
   */
  async carryOut(
    plan: EndDespiteDevicePlan,
    resourceId: number,
    person: Pick<UsageSessionUser, 'id' | 'locale'>,
    isCreator: boolean,
    scope: TransactionScope,
  ): Promise<EndedDespiteDevice> {
    const creatorId = isCreator ? person.id : null;
    const reason = t(person.locale, 'maintenanceReason');
    switch (plan) {
      case 'forced':
        return EndedDespiteDevice.FORCED;
      case 'request-failed':
        return EndedDespiteDevice.MAINTENANCE_REQUEST_FAILED;
      case FailedSessionEndAction.START_MAINTENANCE:
        if (await this.maintenances.hasActiveMaintenance(resourceId, scope)) {
          return EndedDespiteDevice.MAINTENANCE_ACTIVE;
        }
        await this.maintenances.startMaintenanceNow(resourceId, { reason }, creatorId ?? undefined, scope);
        return EndedDespiteDevice.MAINTENANCE_STARTED;
      case FailedSessionEndAction.REQUEST_MAINTENANCE:
        try {
          await this.requests.createRequest(resourceId, creatorId, reason, scope);
        } catch (error) {
          // The transaction runs again by itself after such a conflict.
          if (isSafeToRetry(error)) throw error;
          throw new MaintenanceRequestFilingError(error);
        }
        return EndedDespiteDevice.MAINTENANCE_REQUESTED;
    }
  }
}
