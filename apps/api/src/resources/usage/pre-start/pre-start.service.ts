import { Injectable, Optional } from '@nestjs/common';
import { ReleaseAttempt, ReleaseDecisionService } from '../../release-decisions/release-decision.service';
import type { UsageSessionUser as User } from '@attraccess/application-models';
import type { PreStartOrigin } from '@attraccess/plugins-backend-sdk';
import { hookPrincipal } from './hook-principal';
import type { ReaderUiLanguage } from '../../../plugin-system/reader-ui/host-texts';
import {
  ReaderUiHooksService,
  type PreStartOutcome,
  type StartBlockedView,
} from '../../../plugin-system/reader-ui/reader-ui-hooks.service';
import { SettingsService } from '../../../settings/settings.service';
import { ResourceUsageService } from '../sessions/resource-usage.service';
import { StartBlockedException, StartConfirmationRequiredException } from './start-confirmation.errors';
import { WebStartStepStore } from './web-start-step.store';
import type { StartUsageSessionDto } from '../dtos/startUsageSession.dto';
import type { AuthenticationMethod } from '@attraccess/application-models';

export interface PreStartInput {
  resourceId: number;
  user: User;
  /** As resolved by `ResourceUsageService.resolveStartRequest`. */
  forceTakeOver?: boolean;
  projectId?: number;
  origin: PreStartOrigin;
  supervisorUserId?: number | null;
  readerId?: number;
  cardSessionId?: string;
  /** The card session's language on readers; otherwise the user's preferred language is resolved. */
  language?: ReaderUiLanguage;
  /** plugin -> step keys already confirmed in this start attempt. */
  satisfied?: Record<string, string[]>;
}

/**
 * The one pre-start gate for reader, web, API and supervision starts (ATT-1187). It runs the read-only
 * can-start precheck first, so a user who would be refused anyway never sees a plugin question, then the hooks.
 * A precheck refusal is thrown as is: the caller answers it like the same refusal from `startSession`.
 * Stop and emergency stop never come through here.
 */
@Injectable()
export class PreStartService {
  constructor(
    private readonly usage: ResourceUsageService,
    private readonly hooks: ReaderUiHooksService,
    private readonly webSteps: WebStartStepStore,
    private readonly settings: SettingsService,
    @Optional() private readonly decisions?: ReleaseDecisionService,
  ) {}

  hasHooks(): boolean {
    return this.hooks.hasPreStartHooks();
  }

  /**
   * An attempt the gate refuses ends here, so its denial is counted here. One it lets through is counted by the
   * start; a confirmation question decides nothing.
   */
  async evaluate(input: PreStartInput): Promise<PreStartOutcome> {
    const attempt: ReleaseAttempt = { resourceId: input.resourceId, userId: input.user.id, origin: input.origin };
    let outcome: PreStartOutcome;
    try {
      outcome = await this.runGate(input);
    } catch (error) {
      await this.decisions?.refused(attempt, error);
      throw error;
    }
    if (outcome.decision === 'block') await this.decisions?.denied(attempt, 'plugin_blocked');
    return outcome;
  }

  private async runGate(input: PreStartInput): Promise<PreStartOutcome> {
    if (!this.hooks.hasPreStartHooks()) return { decision: 'allow' };
    // Rethrown, not skipped: a resource that frees up before the start must not start without a hook decision.
    await this.usage.precheckStart(input.resourceId, input.user, input, input.supervisorUserId ?? null);
    return this.hooks.runPreStart({
      resourceId: input.resourceId,
      userId: input.user.id,
      principal: hookPrincipal(input.user),
      action: input.forceTakeOver ? 'takeover' : 'start',
      projectId: input.projectId,
      origin: input.origin,
      language: input.language ?? (await this.settings.resolveLanguage(input.user.locale)),
      readerId: input.readerId,
      cardSessionId: input.cardSessionId,
      satisfied: new Map(Object.entries(input.satisfied ?? {}).map(([plugin, keys]) => [plugin, new Set(keys)])),
    });
  }

  /**
   * Whether a plugin reports this user's start as blocked right now, for the resource UI to show in place of the
   * start button. Informational: {@link gateHttp} stays the authority and still refuses the start.
   */
  async queryStartBlocked(resourceId: number, user: User): Promise<StartBlockedView | null> {
    return this.hooks.queryStartBlocked({
      resourceId,
      userId: user.id,
      principal: hookPrincipal(user),
      language: await this.settings.resolveLanguage(user.locale),
    });
  }

  /** Web and API starts: throws the typed 409 / 403, otherwise lets the start continue. */
  async gateHttp(
    resourceId: number,
    user: User,
    dto: StartUsageSessionDto,
    principal: { origin: 'web' | 'api'; apiTokenId?: number; authenticationMethod?: AuthenticationMethod },
  ): Promise<Record<string, string[]>> {
    const action = dto.forceTakeOver ? 'takeover' : 'start';
    const binding = {
      userId: user.id,
      apiTokenId: principal.apiTokenId,
      authenticationMethod: principal.authenticationMethod,
      resourceId,
      action,
      projectId: dto.projectId,
      origin: principal.origin,
    } as const;
    // Ids are consumed even when no hook is registered (anymore): they are single-use either way.
    const satisfied = this.webSteps.consume(dto.confirmedStepIds, binding);
    const outcome = await this.evaluate({
      resourceId,
      user,
      forceTakeOver: dto.forceTakeOver,
      projectId: dto.projectId,
      origin: principal.origin,
      satisfied,
    });
    if (outcome.decision === 'block') throw new StartBlockedException(outcome.reason);
    if (outcome.decision === 'confirm') {
      const c = outcome.confirmation;
      const { stepId, expiresAtMs } = this.webSteps.issue(
        binding,
        outcome.plugin,
        c.stepKey,
        c.expiresInSec ?? 60,
        satisfied,
      );
      throw new StartConfirmationRequiredException(stepId, {
        title: c.title,
        body: c.body,
        ...(c.tone ? { tone: c.tone } : {}),
        ...(c.confirmLabel ? { confirmLabel: c.confirmLabel } : {}),
        ...(c.cancelLabel ? { cancelLabel: c.cancelLabel } : {}),
        ...(c.countdownTo ? { countdownToMs: new Date(c.countdownTo).getTime() } : {}),
        expiresAtMs,
      });
    }
    // Handed to startSession: the atomic capacity check of the plugins needs the confirmations of this attempt.
    return satisfied;
  }

  /**
   * Supervision approval starts the session for the requester. A `confirm` cannot be asked of anybody there,
   * so it blocks with the plugin's text (documented default); the requester's earlier confirmation is not carried.
   */
  async gateSupervision(resourceId: number, requester: User, dto: StartUsageSessionDto, supervisorUserId: number) {
    const outcome = await this.evaluate({
      resourceId,
      user: requester,
      forceTakeOver: dto.forceTakeOver,
      projectId: dto.projectId,
      origin: 'supervision',
      supervisorUserId,
    });
    if (outcome.decision === 'block') throw new StartBlockedException(outcome.reason);
    if (outcome.decision === 'confirm') {
      // Nobody can be asked here, so the question refuses the start.
      await this.decisions?.denied({ resourceId, userId: requester.id, origin: 'supervision' }, 'plugin_blocked');
      throw new StartBlockedException({
        code: 'CONFIRMATION_REQUIRED',
        title: outcome.confirmation.title,
        body: outcome.confirmation.body,
      });
    }
  }
}
