import { ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import type { ProjectRecord, UsageSession, UsageSessionUser } from '@attraccess/application-models';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

import type { ProjectsService } from '../../../projects/projects.service';
import type { SwitchUsageSessionProjectDto } from '../dtos/switchUsageSessionProject.dto';
import { NoSessionToSwitchError } from '../errors/no-session-to-switch.error';
import { SessionProjectChangedError } from '../errors/session-project-changed.error';

/**
 * Which session a project change means and which project it may go to: the same for moving the whole session and for
 * splitting it.
 */

/**
 * The project as a usage's `project` relation carries it. The flows get it like that: the project as the membership
 * check reads it also carries its owner's profile and the caller's access, which are nobody else's business.
 */
export function toPlainProject(project: ProjectRecord): ProjectRecord {
  const { id, createdAt, updatedAt, archivedAt, name, description, logo } = project;
  return { id, createdAt, updatedAt, archivedAt, name, description, logo };
}

/** The new project, or null for none. A person can only choose a project they are a member of. */
export async function findTargetProject(
  projects: ProjectsService,
  user: UsageSessionUser,
  projectId: number | null | undefined,
): Promise<ProjectRecord | null> {
  if (projectId === undefined) throw new BadRequestException('Project assignment is required');
  // The same membership check as at the start; resolved before the transaction, as it reads on its own connection.
  return projectId === null ? null : toPlainProject(await projects.findOneById(user.id, projectId));
}

/**
 * The running session the request means: the named one, or the caller's own. Only naming somebody else's session is
 * forbidden; without a name, other people's sessions are not the caller's concern, so having none is simply 404.
 */
export function pickChangeableSession(
  sessions: UsageSession[],
  user: UsageSessionUser,
  { usageId, expectedProjectId }: Pick<SwitchUsageSessionProjectDto, 'usageId' | 'expectedProjectId'>,
  projectId: number | null,
): UsageSession {
  const session = sessions.find((candidate) =>
    usageId === undefined ? candidate.userId === user.id : candidate.id === usageId,
  );
  if (!session) throw new NoSessionToSwitchError();
  if (session.userId !== user.id) {
    throw new ForbiddenException('Only the owner of a running session can change its project');
  }
  if (session.usageAction !== ResourceUsageAction.Usage || session.resource?.type !== ResourceType.Machine) {
    throw new BadRequestException('Only running machine sessions can change their project');
  }
  // Before the target: whoever saw another project has to look again, also when it is on the target by now.
  if (expectedProjectId !== undefined && session.projectId !== expectedProjectId) {
    throw new SessionProjectChangedError();
  }
  if (session.projectId === projectId) {
    throw new BadRequestException('The session already belongs to this project');
  }
  return session;
}
