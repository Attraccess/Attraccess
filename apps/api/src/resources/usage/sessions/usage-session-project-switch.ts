import {
  PROJECT_CHANGE_FLOW_NODE,
  PROJECT_CHANGE_FORM_ACTION,
  ProjectChangeMode,
  ProjectSwitchCharging,
} from '@attraccess/application-models';
import type {
  UsageSession,
  UsageSessionUser,
  UsageSessionWithParties,
  UsageFormSubmissionDraft,
} from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';

import { AUDIT_RECORDER, AuditRecorder } from '../../../audit/recorder/audit-event';
import { isBillingLicensed, unbilledPricing } from '../../../billing/billing-license';
import { LicenseService } from '../../../license/license.service';
import { BillingService } from '../../../billing/charges/billing.service';
import type { TransactionScope } from '../../../database/unit-of-work';
import { ResourceFormsService } from '../../forms/forms.service';
import type { FinalCollection } from '../../metering/resource-metering.service';
import type { ContinuationDraft } from '../usage-session-store.port';
import type { SwitchUsageSessionProjectDto } from '../dtos/switchUsageSessionProject.dto';
import { SessionChangeInterruptedError } from '../errors/session-change-interrupted.error';
import { ActiveSessionCounts, UsageLifecycle } from '../lifecycle/usage-lifecycle';
import { flowProject, usageFlowPayload } from '../lifecycle/usage-flow-payload';
import { assertNewSessionPayableAfterCharge } from './switch-balance-precheck';
import { UsageSessionNotifications } from './usage-session-notifications';
import {
  ProjectChangeOptions,
  ProjectChangeRun,
  UsageSessionProjectChanges,
  projectChangeAuditDetails,
} from './usage-session-project-changes';

/** A switch that is reserved: the continuation exists but is not visible yet. */
interface PreparedProjectSwitch {
  previous: UsageSession;
  continuation: UsageSessionWithParties;
  switchTime: Date;
  formSubmissions: UsageFormSubmissionDraft[];
  activeSessions: ActiveSessionCounts;
  /** Whether billing was there when the switch began, for the part that ends and the one that starts. */
  billing: boolean;
}

/**
 * Splits a running session between two projects without stopping the machine: the current usage ends and a
 * continuation for the new project starts at the same instant. It is a session change like a takeover (one attempt, one turn on the
 * machine, all or nothing), but only the project-switch flows and forms take part in it.
 */
@Injectable()
export class UsageSessionProjectSwitch {
  constructor(
    private readonly lifecycle: UsageLifecycle,
    private readonly changes: UsageSessionProjectChanges,
    private readonly billingService: BillingService,
    private readonly licenseService: LicenseService,
    private readonly resourceFormsService: ResourceFormsService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly notifications: UsageSessionNotifications,
  ) {}

  switchProject(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    options: ProjectChangeOptions = {},
  ): Promise<UsageSession> {
    return this.changes.run(resourceId, user, dto, options, (run) => this.switchNow(resourceId, user, dto, run));
  }

  private async switchNow(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    { attemptId, auditOrigin, projectId }: ProjectChangeRun,
  ): Promise<UsageSession> {
    // Before any transaction, like the other reads that use a connection of their own.
    const billing = await isBillingLicensed(this.licenseService);
    const prepared = await this.prepare(resourceId, user, dto, projectId, attemptId, billing);
    const { previous, continuation, switchTime, formSubmissions } = prepared;

    let chargeTransactionId: number | undefined;
    const switched = await this.changes.abortOnFailure(attemptId, resourceId, async () => {
      // The meter boundary comes first: a meter that cannot be read refuses the switch before any flow ran.
      const final: FinalCollection = await this.lifecycle.handOverMeters(previous.id, continuation.id, switchTime);
      if (billing && continuation.projectSwitchCharging === ProjectSwitchCharging.NEW_SESSION) {
        await assertNewSessionPayableAfterCharge(this.lifecycle, this.billingService, {
          resourceId,
          previousUsageId: previous.id,
          continuation,
          switchTime,
          final,
          user,
        });
      }
      await this.lifecycle.runUsageFlow(
        undefined,
        resourceId,
        PROJECT_CHANGE_FLOW_NODE[ProjectChangeMode.SPLIT],
        {
          ...usageFlowPayload(previous, formSubmissions),
          switchTime,
          previousUsageId: previous.id,
          newUsageId: continuation.id,
          previousProjectId: previous.projectId,
          newProjectId: projectId,
          previousProject: flowProject(previous.project ?? null),
          newProject: flowProject(continuation.project ?? null),
          activeSessions: prepared.activeSessions,
        },
        'project switch',
        { lifecycleAttemptId: attemptId, actorUserId: auditOrigin.id ?? user.id },
      );
      return this.lifecycle.transaction(async (scope) => {
        const committed = await this.commit(scope, resourceId, user, prepared, attemptId, final);
        chargeTransactionId = committed.chargeTransactionId;
        await this.audit.record(
          {
            domain: 'resource',
            action: 'usage_session.project_switched',
            actor: auditOrigin,
            subject: { type: 'resource', id: resourceId },
            details: projectChangeAuditDetails(previous, projectId, { newUsageId: continuation.id }),
          },
          scope,
        );
        return committed.session;
      });
    });
    await this.notifications.notifyProjectSwitched(previous, switched, switchTime, chargeTransactionId);
    return switched;
  }

  private prepare(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    projectId: number | null,
    attemptId: string,
    billing: boolean,
  ): Promise<PreparedProjectSwitch> {
    const { sessions } = this.lifecycle;
    return this.lifecycle.transaction(async (scope) => {
      const { session: previous, activeSessions } = await this.changes.reserveChangeableSession(
        scope,
        resourceId,
        user,
        dto,
        projectId,
      );
      const switchTime = new Date();
      const { projectSwitchCharging } = await this.billingService.getResourceBillingConfiguration(resourceId, scope);
      const pricing = await this.continuationPricing(resourceId, previous, billing, scope);
      const continuation = await sessions.createContinuationSession(
        { previousUsageId: previous.id, startTime: switchTime, projectId, projectSwitchCharging, pricing },
        scope,
      );
      const formSubmissions = await this.resourceFormsService.prepareRequiredSubmissions({
        resourceId,
        action: PROJECT_CHANGE_FORM_ACTION[ProjectChangeMode.SPLIT],
        submissions: dto.formSubmissions,
        userId: user.id,
        resourceUsageId: continuation.id,
        scope,
      });
      if (billing && projectSwitchCharging === ProjectSwitchCharging.NEW_SESSION) {
        // Refused before anything happens when the balance cannot pay for another session even now.
        await this.billingService.validateResourceUsageStart(resourceId, continuation, user, scope);
      }
      await sessions.saveAttempt(
        {
          id: attemptId,
          resourceId,
          kind: 'project-switch',
          candidateUsageId: continuation.id,
          previousUsageId: previous.id,
          transitionTime: switchTime,
          formSubmissions,
          billingItems: [],
        },
        scope,
      );
      return { previous, continuation, switchTime, formSubmissions, activeSessions, billing };
    });
  }

  /**
   * The prices of the continuation when it cannot take over those of the part that ends: none without billing, and the
   * current ones after a part that started without billing. Undefined keeps the prices frozen at the session start.
   */
  private async continuationPricing(
    resourceId: number,
    previous: UsageSession,
    billing: boolean,
    scope: TransactionScope,
  ): Promise<ContinuationDraft['pricing']> {
    if (!billing) return unbilledPricing(previous.meterRates);
    if (await this.billingService.hasUsageBill(previous.id, scope)) return undefined;
    const configuration = await this.billingService.getResourceBillingConfiguration(resourceId, scope);
    return {
      sessionDurationCreditsPerMinute: configuration.creditsPerMinute,
      operatingDurationCreditsPerMinute: configuration.creditsPerOperatingMinute,
      creditsPerUsage: configuration.creditsPerUsage,
      meterRates: this.lifecycle.metered ? await this.lifecycle.sessions.findMeterRates(resourceId, scope) : [],
    };
  }

  /** Ends and bills the old part and publishes the continuation, as one change. */
  private async commit(
    scope: TransactionScope,
    resourceId: number,
    user: UsageSessionUser,
    { previous, continuation, switchTime, billing }: PreparedProjectSwitch,
    attemptId: string,
    final: FinalCollection,
  ) {
    const { sessions } = this.lifecycle;
    const attempt = await this.lifecycle.getAttemptOfCandidate(scope, attemptId, resourceId, continuation.id);
    await sessions.inheritDeadline(previous.id, continuation.id, scope);
    // Submitted forms belong to the continuation, billing items the flows added to the part that ends.
    await this.lifecycle.applyLifecycleDrafts(scope, attempt);
    // No end notes: the session goes on.
    const { chargeTransactionId } = await this.lifecycle.endAndSettle(
      scope,
      previous.id,
      { endTime: switchTime, endNotes: null },
      final,
      billing,
      'Usage session changed during the project switch',
    );
    // After the old part's charge, which a charging mode with its own balance check has to see.
    if (billing) await this.billingService.handleResourceUsageContinuation(resourceId, continuation, user, scope);
    if (!(await sessions.publishSession(continuation.id, scope))) throw new SessionChangeInterruptedError();
    await sessions.deleteAttempt(attemptId, resourceId, scope);
    return {
      chargeTransactionId,
      session: await sessions.findSessionWithRelations(continuation.id, 'started', scope),
    };
  }
}
