import { formatUserDisplayName } from '@attraccess/shared';
import type { SupervisionRequestDto } from './dtos/supervisionRequest.dto';
import type { StoredSupervisionRequest } from './supervision-store';

/** A pending request as one supervisor sees it. */
export function toSupervisionRequestDto(
  request: StoredSupervisionRequest,
  recipientSupervisorId: number,
): SupervisionRequestDto {
  return {
    id: request.id,
    resourceId: request.resourceId,
    requesterUserId: request.requester.id,
    requesterUsername: request.requester.username,
    requesterDisplayName: formatUserDisplayName(request.requester),
    // For reader requests (no single named supervisor) report the recipient so the web popup
    // shows up consistently for whoever received it.
    supervisorUserId: request.supervisorUserId ?? recipientSupervisorId,
    notes: request.dto.notes ?? null,
    createdAt: new Date(request.createdAt),
    expiresAt: new Date(request.expiresAt),
  };
}
