import type { ProjectRecord, UsageSession, UsageSessionUser } from '@attraccess/application-models';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import type { AuditActor } from '../../../audit/recorder/audit-event';
import type { TransactionScope } from '../../../database/unit-of-work';
import { ProjectsService } from '../../../projects/projects.service';
import type { SwitchUsageSessionProjectDto } from '../dtos/switchUsageSessionProject.dto';
import { MachineBusyError } from '../errors/machine-busy.error';
import { ActiveSessionCounts, UsageLifecycle } from '../lifecycle/usage-lifecycle';
import { findTargetProject, pickChangeableSession } from './project-change-target';
import { UsageSessionEnds } from './usage-session-ends';
import { UsageSessionRecords } from './usage-session-records';

export interface ProjectChangeOptions {
  auditOrigin?: AuditActor;
}

/** One project change under way: its attempt, who it is recorded for and the project it goes to. */
export interface ProjectChangeRun {
  attemptId: string;
  auditOrigin: AuditActor;
  /** The new project, or null for none. */
  project: ProjectRecord | null;
  projectId: number | null;
}

/** The running session a project change reserved, with the machine's counts for the flows. */
export interface ReservedChangeableSession {
  session: UsageSession;
  activeSessions: ActiveSessionCounts;
}

/** The audit details both ways of changing the project record; `extra` adds what only one of them has. */
export function projectChangeAuditDetails(
  session: UsageSession,
  projectId: number | null,
  extra: Record<string, number> = {},
): Record<string, number> {
  return {
    usageId: session.id,
    ...extra,
    usageUserId: session.userId as number,
    ...(session.projectId === null ? {} : { previousProjectId: session.projectId }),
    ...(projectId === null ? {} : { projectId }),
  };
}

/**
 * The steps moving a whole session and splitting it share: one session change on the machine, the target project,
 * the running session it applies to, and the abort of the attempt when the change fails.
 */
@Injectable()
export class UsageSessionProjectChanges {
  constructor(
    private readonly lifecycle: UsageLifecycle,
    private readonly ends: UsageSessionEnds,
    private readonly records: UsageSessionRecords,
    private readonly projectsService: ProjectsService,
  ) {}

  /** Runs `change` as one session change on the machine: one attempt, one turn, after the target project is found. */
  run<T>(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    options: ProjectChangeOptions,
    change: (run: ProjectChangeRun) => Promise<T>,
  ): Promise<T> {
    const attemptId = randomUUID();
    return this.ends.runSessionChange(resourceId, attemptId, async () => {
      const auditOrigin =
        options.auditOrigin ?? ({ id: user.id, authenticationMethod: 'session' } satisfies AuditActor);
      const project = await findTargetProject(this.projectsService, user, dto.projectId);
      return change({ attemptId, auditOrigin, project, projectId: project?.id ?? null });
    });
  }

  /**
   * The refusals of a project change that can be told before anything is asked of the person, such as its forms. The
   * change itself checks again.
   */
  async assertChangeable(resourceId: number, user: UsageSessionUser, dto: SwitchUsageSessionProjectDto): Promise<void> {
    const projectId = (await findTargetProject(this.projectsService, user, dto.projectId))?.id ?? null;
    pickChangeableSession(await this.records.getActiveSessionsForResource(resourceId), user, dto, projectId);
  }

  /** The running session the change means, once the machine is free for it; within the transaction that reserves it. */
  async reserveChangeableSession(
    scope: TransactionScope,
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    projectId: number | null,
  ): Promise<ReservedChangeableSession> {
    const sessionLimit = await this.lifecycle.getSessionLimit(scope, resourceId);
    const sharedMachine = sessionLimit > 1;
    await this.lifecycle.assertLifecycleAvailable(scope, resourceId, sharedMachine);
    const active = await this.records.getActiveSessionsForResource(resourceId, scope);
    const session = pickChangeableSession(active, user, dto, projectId);
    if (sharedMachine && (await this.lifecycle.sessions.isSessionBeingEnded(session.id, scope))) {
      throw new MachineBusyError();
    }
    return {
      session,
      activeSessions: { before: active.length, after: active.length, limit: sessionLimit },
    };
  }

  /** Runs the reserved change; when it fails, its attempt is aborted, so the session is free again. */
  async abortOnFailure<T>(attemptId: string, resourceId: number, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      await this.lifecycle.abortLifecycleAttempt(attemptId, resourceId);
      throw error;
    }
  }
}
