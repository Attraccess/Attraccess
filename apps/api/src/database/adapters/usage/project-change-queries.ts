import { Project, ResourceUsage, ResourceUsageLifecycleAttempt } from '@attraccess/database-entities';
import { PROJECT_CHANGE_KINDS } from '@attraccess/application-models';
import { EntityManager, In } from 'typeorm';
import { activeUsageWhere } from './active-usage-queries';

/**
 * ATT-1421: the queries of changing the project of a session, while it runs (whole or split) or after it ended.
 */

/** A session with what changing its project after the end shows: its user, project and resource. */
export function findSessionForProjectChange(
  manager: EntityManager,
  resourceId: number,
  usageId: number,
): Promise<ResourceUsage | null> {
  return manager.getRepository(ResourceUsage).findOne({
    where: { id: usageId, resourceId },
    relations: { user: true, project: true, resource: true },
  });
}

/** Sets the project of a session and reads it back with its resource, user and project. */
export async function assignProject(
  manager: EntityManager,
  usageId: number,
  projectId: number | null,
): Promise<ResourceUsage> {
  const repository = manager.getRepository(ResourceUsage);
  await repository.update(usageId, { projectId });
  return repository.findOneOrFail({ where: { id: usageId }, relations: { resource: true, user: true, project: true } });
}

/** Whether the project still exists; holds off its delete until the transaction ends. */
export async function lockProject(manager: EntityManager, projectId: number): Promise<boolean> {
  // FOR KEY SHARE, as the foreign key of a session takes it: it holds off the delete and nothing else.
  const project = await manager
    .createQueryBuilder(Project, 'project')
    .select('project.id')
    .where('project.id = :projectId', { projectId })
    .setLock('for_key_share')
    .getOne();
  return project !== null;
}

/** Moves a running session to another project; false when it no longer runs. */
export async function assignRunningProject(
  manager: EntityManager,
  usageId: number,
  projectId: number | null,
): Promise<boolean> {
  const result = await manager.update(ResourceUsage, { id: usageId, ...activeUsageWhere() }, { projectId });
  return result.affected === 1;
}

/** Whether a project change (either mode) of the running session is pending. */
export function isSessionBeingSwitched(manager: EntityManager, usageId: number): Promise<boolean> {
  return manager.existsBy(ResourceUsageLifecycleAttempt, {
    kind: In([...PROJECT_CHANGE_KINDS]),
    previousUsageId: usageId,
  });
}

/** Whether a project change (either mode) of any session of the resource is pending. */
export function isProjectSwitchPending(manager: EntityManager, resourceId: number): Promise<boolean> {
  return manager.existsBy(ResourceUsageLifecycleAttempt, { resourceId, kind: In([...PROJECT_CHANGE_KINDS]) });
}
