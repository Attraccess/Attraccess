import { ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import type { ReleaseOrigin, UsageSession, UsageSessionUser } from '@attraccess/application-models';

import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { UsageResourceGate } from '../authorization/usage-resource-gate';

import { RESOURCE_USAGE_LOG_CONTEXT } from '../lifecycle/usage-lifecycle';

import { USAGE_SESSION_STORE, UsageSessionStore } from '../usage-session-store.port';

import { UsageSessionNotifications } from './usage-session-notifications';

import { ACCESS_ONLY_DOOR_MESSAGE } from '../../reader-capabilities/reader-capabilities';
import { ReleaseDecisionService } from '../../release-decisions/release-decision.service';

type DoorActionUser = UsageSessionUser;

/**
 * Door lock, unlock, unlatch and open: stored as already-ended usage records. Every entry point (web, readers)
 * goes through here, so the access-only refusals apply everywhere.
 */
@Injectable()
export class UsageDoorActions {
  private readonly logger = new Logger(RESOURCE_USAGE_LOG_CONTEXT);

  constructor(
    @Inject(USAGE_SESSION_STORE) private readonly sessions: UsageSessionStore,
    private readonly gate: UsageResourceGate,
    private readonly notifications: UsageSessionNotifications,
    @Optional() private readonly decisions?: ReleaseDecisionService,
  ) {}

  private async handleDoorAction(
    resourceId: number,
    user: DoorActionUser,
    action: ResourceUsageAction,
    released?: () => Promise<void> | undefined,
  ): Promise<UsageSession> {
    this.logger.debug(`persisting door action for resource ${resourceId}`, { resourceId, action, userId: user.id });

    const usage = await this.sessions.recordDoorAction({ resourceId, userId: user.id, action });
    // Counted once stored: a door flow that fails afterwards does not take the release back.
    await released?.();

    await this.notifications.emitUsageEvent(usage.id);

    return usage;
  }

  async lockDoor(resourceId: number, user: DoorActionUser): Promise<UsageSession> {
    const resource = await this.gate.getResource(resourceId, user, {
      checkMaintenance: true,
      checkControlPermission: true,
    });

    if (resource.type !== ResourceType.Door) {
      throw new BadRequestException('Resource is not a door');
    }
    if (resource.accessOnly) {
      throw new BadRequestException(ACCESS_ONLY_DOOR_MESSAGE);
    }

    return await this.handleDoorAction(resourceId, user, ResourceUsageAction.DoorLock);
  }

  /** Whether an unlock of this resource is the Open of an access-only door (see unlockDoor). */
  async isAccessOnlyDoor(resourceId: number): Promise<boolean> {
    const resource = await this.sessions.findResource(resourceId);
    return resource?.type === ResourceType.Door && resource.accessOnly === true;
  }

  /** An action that lets someone in: counted as one release decision. Locking is not a release. */
  private async release(
    resourceId: number,
    user: DoorActionUser,
    origin: ReleaseOrigin,
    action: (released: () => Promise<void> | undefined) => Promise<UsageSession>,
  ): Promise<UsageSession> {
    const attempt = { resourceId, userId: user.id, origin };
    let counted = false;
    try {
      return await action(() => {
        counted = true;
        return this.decisions?.granted(attempt);
      });
    } catch (error) {
      if (!counted) await this.decisions?.refused(attempt, error);
      throw error;
    }
  }

  /** Also the Open of an access-only door: readers that predate access-only doors send unlock for it. */
  unlockDoor(resourceId: number, user: DoorActionUser, origin: ReleaseOrigin = 'web'): Promise<UsageSession> {
    return this.release(resourceId, user, origin, (released) => this.unlock(resourceId, user, released));
  }

  unlatchDoor(resourceId: number, user: DoorActionUser, origin: ReleaseOrigin = 'web'): Promise<UsageSession> {
    return this.release(resourceId, user, origin, (released) => this.unlatch(resourceId, user, released));
  }

  /** The only action of an access-only door, recorded as a door unlock so the door-unlocked flows run. */
  openDoor(resourceId: number, user: DoorActionUser, origin: ReleaseOrigin = 'web'): Promise<UsageSession> {
    return this.release(resourceId, user, origin, (released) => this.open(resourceId, user, released));
  }

  private async unlock(resourceId: number, user: DoorActionUser, released: () => Promise<void> | undefined) {
    const resource = await this.gate.getResource(resourceId, user, {
      checkMaintenance: true,
      checkControlPermission: true,
    });
    if (resource.type !== ResourceType.Door) {
      throw new BadRequestException('Resource is not a door');
    }

    return await this.handleDoorAction(resourceId, user, ResourceUsageAction.DoorUnlock, released);
  }

  private async unlatch(resourceId: number, user: DoorActionUser, released: () => Promise<void> | undefined) {
    const resource = await this.gate.getResource(resourceId, user, {
      checkMaintenance: true,
      checkControlPermission: true,
    });
    if (resource.type !== ResourceType.Door) {
      throw new BadRequestException(
        `Resource (ID: ${resourceId}${resource.name ? `, Name: ${resource.name}` : ''}) is not a door`,
      );
    }

    if (resource.accessOnly) {
      throw new BadRequestException(ACCESS_ONLY_DOOR_MESSAGE);
    }

    if (!resource.separateUnlockAndUnlatch) {
      throw new BadRequestException(
        `Door (ID: ${resourceId}${resource.name ? `, Name: ${resource.name}` : ''}) does not support unlatching`,
      );
    }

    return await this.handleDoorAction(resourceId, user, ResourceUsageAction.DoorUnlatch, released);
  }

  private async open(resourceId: number, user: DoorActionUser, released: () => Promise<void> | undefined) {
    const resource = await this.gate.getResource(resourceId, user, {
      checkMaintenance: true,
      checkControlPermission: true,
    });
    if (resource.type !== ResourceType.Door) {
      throw new BadRequestException('Resource is not a door');
    }
    if (!resource.accessOnly) {
      throw new BadRequestException('This door is not access only: use lock and unlock');
    }

    return await this.handleDoorAction(resourceId, user, ResourceUsageAction.DoorUnlock, released);
  }
}
