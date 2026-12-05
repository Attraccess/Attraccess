import {
  PROJECT_CHANGE_FLOW_NODE,
  PROJECT_CHANGE_FORM_ACTION,
  ProjectChangeMode,
} from '@attraccess/application-models';
import type { UsageSession, UsageSessionUser } from '@attraccess/application-models';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import { AUDIT_RECORDER, AuditRecorder } from '../../../audit/recorder/audit-event';
import { ResourceFormsService } from '../../forms/forms.service';
import type { SwitchUsageSessionProjectDto } from '../dtos/switchUsageSessionProject.dto';
import { SessionChangeInterruptedError } from '../errors/session-change-interrupted.error';
import { UsageLifecycle } from '../lifecycle/usage-lifecycle';
import { flowProject, usageFlowPayload } from '../lifecycle/usage-flow-payload';
import { UsageSessionNotifications } from './usage-session-notifications';
import {
  ProjectChangeOptions,
  ProjectChangeRun,
  UsageSessionProjectChanges,
  projectChangeAuditDetails,
} from './usage-session-project-changes';

/**
 * Moves a whole running session to another project: the usage record keeps running and only its project changes, so
 * everything used in it so far counts for the new project. Nothing is metered, billed, ended or started. It is still a
 * session change (one attempt, one turn on the machine, all or nothing), because the project-reassign flows and forms
 * take part and may refuse it.
 */
@Injectable()
export class UsageSessionProjectReassign {
  constructor(
    private readonly lifecycle: UsageLifecycle,
    private readonly changes: UsageSessionProjectChanges,
    private readonly resourceFormsService: ResourceFormsService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly notifications: UsageSessionNotifications,
  ) {}

  reassignProject(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    options: ProjectChangeOptions = {},
  ): Promise<UsageSession> {
    return this.changes.run(resourceId, user, dto, options, (run) => this.reassignNow(resourceId, user, dto, run));
  }

  private async reassignNow(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    { attemptId, auditOrigin, project, projectId }: ProjectChangeRun,
  ): Promise<UsageSession> {
    const { session, changeTime, formSubmissions, activeSessions } = await this.prepare(
      resourceId,
      user,
      dto,
      projectId,
      attemptId,
    );

    const reassigned = await this.changes.abortOnFailure(attemptId, resourceId, async () => {
      await this.lifecycle.runUsageFlow(
        undefined,
        resourceId,
        PROJECT_CHANGE_FLOW_NODE[ProjectChangeMode.WHOLE_SESSION],
        {
          ...usageFlowPayload(session, formSubmissions),
          changeTime,
          usageId: session.id,
          previousProjectId: session.projectId,
          newProjectId: projectId,
          previousProject: flowProject(session.project ?? null),
          newProject: flowProject(project),
          activeSessions,
        },
        'project reassign',
        { lifecycleAttemptId: attemptId, actorUserId: auditOrigin.id ?? user.id },
      );
      return this.lifecycle.transaction(async (scope) => {
        const attempt = await this.lifecycle.getLifecycleAttempt(scope, attemptId, resourceId);
        // Found before the flow, which may take a while: nothing holds the project back from being deleted meanwhile.
        if (projectId !== null && !(await this.lifecycle.sessions.lockProject(projectId, scope))) {
          throw new NotFoundException('Project not found');
        }
        if (!(await this.lifecycle.sessions.assignRunningProject(session.id, projectId, scope))) {
          throw new SessionChangeInterruptedError();
        }
        // The submitted forms and the billing items the flows added go on the running record, like everything else.
        await this.lifecycle.applyLifecycleDrafts(scope, attempt);
        await this.lifecycle.sessions.deleteAttempt(attemptId, resourceId, scope);
        await this.audit.record(
          {
            domain: 'resource',
            action: 'usage_session.project_reassigned',
            actor: auditOrigin,
            subject: { type: 'resource', id: resourceId },
            details: projectChangeAuditDetails(session, projectId),
          },
          scope,
        );
        return this.lifecycle.sessions.findSessionWithRelations(session.id, 'started', scope);
      });
    });
    this.notifications.notifyProjectReassigned(session, reassigned, changeTime);
    return reassigned;
  }

  private prepare(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    projectId: number | null,
    attemptId: string,
  ) {
    return this.lifecycle.transaction(async (scope) => {
      const { session, activeSessions } = await this.changes.reserveChangeableSession(
        scope,
        resourceId,
        user,
        dto,
        projectId,
      );
      const changeTime = new Date();
      const formSubmissions = await this.resourceFormsService.prepareRequiredSubmissions({
        resourceId,
        action: PROJECT_CHANGE_FORM_ACTION[ProjectChangeMode.WHOLE_SESSION],
        submissions: dto.formSubmissions,
        userId: user.id,
        resourceUsageId: session.id,
        scope,
      });
      // The attempt reserves the running session: no stop, takeover or other change of it can start meanwhile.
      await this.lifecycle.sessions.saveAttempt(
        {
          id: attemptId,
          resourceId,
          kind: 'project-reassign',
          candidateUsageId: null,
          previousUsageId: session.id,
          transitionTime: changeTime,
          formSubmissions,
          billingItems: [],
        },
        scope,
      );
      return { session, changeTime, formSubmissions, activeSessions };
    });
  }
}
