import {
  BillingTransactionStatus,
  IntroductionHistoryAction,
  MaintenanceRequestStatus,
  ProjectInvitationStatus,
  ProjectMemberRole,
  ResourceIntroducerType,
  toUserSummary,
  type ProjectRecord,
} from '@attraccess/application-models';
import type { BillingTransaction, Message, User } from '@attraccess/database-entities';
import { toTransactionDetail } from '../../database/adapters/billing/billing-mappers';
import { toMessage, toMessagingUser } from '../../database/adapters/messaging/typeorm-conversation-store';
import { toActorUser } from '../../database/adapters/resources/maintenance-mappers';
import { toBillingTransactionDto } from '../../billing/dto/billing-dto.mapper';
import { toProjectDto, toProjectInvitationDto, toProjectMemberDto } from '../../projects/dto/project.dto';
import {
  toMaintenanceDto,
  toMaintenanceRequestDto,
} from '../../resources/maintenances/dtos/maintenance-records.mapper';
import { toResourceIntroducerDto } from '../../resources/introducers/dtos/resource-introducer.dto';
import { toIntroductionDto } from '../../resources/introductions/dtos/introduction-records.dto';
import { expectOnlyUserSummaries, privateUser, privateUserRecord } from './user-summary.test-fixture';

const at = new Date('2026-09-28T10:00:00Z');

/** A stored user row as TypeORM reads it, with secrets, lock state and the password hash of its login. */
const userRow = (id: number) =>
  ({
    ...privateUserRecord(id),
    authenticationDetails: [{ id: 1, type: 'local_password', password: 'hash' }],
    userRoles: [{ roleId: 1 }],
  }) as unknown as User;

const project = (ownerId: number): ProjectRecord => ({
  id: 9,
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  name: 'Thesis',
  description: null,
  logo: null,
  owner: privateUser(ownerId),
});

/** ATT-1449: a response that names another user carries the user summary and nothing else. */
describe('user summaries in responses', () => {
  it('makes the summary field by field and marks a deleted account', () => {
    expect(toUserSummary(privateUserRecord(2))).toEqual({
      id: 2,
      username: 'user-2',
      firstName: 'First 2',
      lastName: 'Last 2',
      isDeleted: false,
    });
    expect(toUserSummary({ ...privateUser(2), deletedAt: at }).isDeleted).toBe(true);
  });

  describe('billing transactions', () => {
    const row = {
      id: 1,
      userId: 2,
      createdAt: at,
      updatedAt: at,
      amount: 5,
      initiatorId: 3,
      initiator: userRow(3),
      resourceUsageId: null,
      refundOfId: null,
      status: BillingTransactionStatus.Completed,
      items: [],
    } as unknown as BillingTransaction;

    it('names the initiator with a summary when read from storage', () => {
      expect(expectOnlyUserSummaries(toBillingTransactionDto(toTransactionDetail(row)))).toEqual(['$.initiator']);
    });

    it('reduces the initiator to a summary even when a store hands over more', () => {
      const detail = { ...toTransactionDetail(row), initiator: privateUserRecord(3) };
      expect(expectOnlyUserSummaries(toBillingTransactionDto(detail))).toEqual(['$.initiator']);
    });
  });

  describe('messaging', () => {
    const message = {
      id: 1,
      conversationId: 4,
      senderId: 2,
      content: 'Hi',
      referenceType: null,
      referenceId: null,
      referenceLabel: null,
      referenceUrl: null,
      createdAt: at,
      sender: userRow(2),
    } as unknown as Message;

    it('names the sender of a message (list and live event) with a summary', () => {
      expect(expectOnlyUserSummaries(toMessage(message))).toEqual(['$.sender']);
    });

    it('names the other participant of a conversation with a summary', () => {
      expect(expectOnlyUserSummaries({ otherParticipant: toMessagingUser(userRow(3)) })).toEqual([
        '$.otherParticipant',
      ]);
    });
  });

  describe('projects', () => {
    it('names the owner, members and both sides of an invitation with summaries', () => {
      const member = { id: 1, projectId: 9, userId: 5, role: ProjectMemberRole.MEMBER, joinedAt: at };
      const invitation = {
        id: 1,
        projectId: 9,
        inviterId: 4,
        invitedUserId: 6,
        status: ProjectInvitationStatus.PENDING,
        requestedRole: ProjectMemberRole.MEMBER,
        respondedAt: null,
        createdAt: at,
        updatedAt: at,
        project: project(4),
        inviter: privateUserRecord(4),
        invitedUser: privateUserRecord(6),
      };

      expect(expectOnlyUserSummaries(toProjectDto(project(4)))).toEqual(['$.owner']);
      expect(expectOnlyUserSummaries(toProjectMemberDto({ ...member, user: privateUserRecord(5) }))).toEqual([
        '$.user',
      ]);
      expect(expectOnlyUserSummaries(toProjectInvitationDto(invitation))).toEqual([
        '$.project.owner',
        '$.inviter',
        '$.invitedUser',
      ]);
    });
  });

  describe('maintenances and maintenance requests', () => {
    const maintenance = {
      id: 9,
      createdAt: at,
      updatedAt: at,
      resourceId: 2,
      startTime: at,
      endTime: null,
      reason: null,
      completedAt: at,
      createdByUser: toActorUser(userRow(3)),
      completedByUser: privateUserRecord(4),
    };

    it('names who created and completed a maintenance with summaries', () => {
      expect(expectOnlyUserSummaries(toMaintenanceDto(maintenance))).toEqual(['$.createdByUser', '$.completedByUser']);
    });

    it('names who created and resolved a request with summaries', () => {
      const dto = toMaintenanceRequestDto({
        id: 1,
        createdAt: at,
        updatedAt: at,
        resourceId: 2,
        reason: 'noise',
        status: MaintenanceRequestStatus.RESOLVED,
        resolvedAt: at,
        createdByUser: privateUserRecord(5),
        resolvedByUser: toActorUser(userRow(6)),
        resultingMaintenance: maintenance,
      });
      expect(expectOnlyUserSummaries(dto)).toEqual([
        '$.createdByUser',
        '$.resolvedByUser',
        '$.resultingMaintenance.createdByUser',
        '$.resultingMaintenance.completedByUser',
      ]);
    });

    it('keeps an unread user absent and a deleted one null', () => {
      expect(toActorUser(undefined)).toBeUndefined();
      expect(toActorUser(null)).toBeNull();
    });
  });

  it('names an introducer with a summary', () => {
    const dto = toResourceIntroducerDto({
      id: 1,
      type: ResourceIntroducerType.INTRODUCER,
      resourceId: 2,
      userId: 3,
      resourceGroupId: null,
      grantedAt: at,
      user: privateUserRecord(3),
    });
    expect(expectOnlyUserSummaries(dto)).toEqual(['$.user']);
  });

  it('names the receiver, tutor and the people in the history of an introduction with summaries', () => {
    const dto = toIntroductionDto({
      id: 1,
      resourceId: 2,
      resourceGroupId: null,
      receiverUserId: 3,
      tutorUserId: 4,
      completedAt: at,
      retrainingNotifiedAt: null,
      retrainingRequiredAuditedAt: null,
      createdAt: at,
      receiverUser: toActorUser(userRow(3)),
      tutorUser: privateUserRecord(4),
      history: [
        {
          id: 5,
          introductionId: 1,
          action: IntroductionHistoryAction.GRANT,
          performedByUserId: 4,
          comment: null,
          createdAt: at,
          performedByUser: privateUserRecord(4),
        },
      ],
    });
    expect(expectOnlyUserSummaries(dto).sort()).toEqual([
      '$.history[0].performedByUser',
      '$.receiverUser',
      '$.tutorUser',
    ]);
  });
});
