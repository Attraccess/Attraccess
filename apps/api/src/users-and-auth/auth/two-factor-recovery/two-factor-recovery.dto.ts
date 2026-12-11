import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TwoFactorStatusDto } from '../two-factor.dto';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export const RECOVERY_METHODS = ['in_person', 'card_tap'] as const;
export type RequestedRecoveryMethod = (typeof RECOVERY_METHODS)[number];

export class IssueRecoveryDto {
  @ApiProperty({
    description: 'How the administrator verified the identity of the person',
    enum: RECOVERY_METHODS,
    enumName: 'TwoFactorRecoveryMethod',
  })
  @IsIn(RECOVERY_METHODS)
  method: RequestedRecoveryMethod;

  @ApiProperty({ description: 'Why the recovery is needed', minLength: 10, maxLength: 500 })
  @IsString()
  @Length(10, 500)
  reason: string;

  @ApiPropertyOptional({ description: 'The passed card-tap identity check; required for the method card_tap' })
  @IsOptional()
  @IsUUID()
  identityCheckId?: string;
}

export class RecoveryDecisionDto {
  @ApiProperty({ description: 'A short note for the decision', minLength: 3, maxLength: 500 })
  @IsString()
  @Length(3, 500)
  note: string;
}

export class RecoveryRequestDto {
  @ApiProperty() id: number;
  @ApiProperty() userId: number;
  @ApiProperty() requesterId: number;
  @ApiProperty({ description: 'Display name of the requesting administrator' }) requesterName: string;
  @ApiProperty({ enum: RECOVERY_METHODS, enumName: 'TwoFactorRecoveryMethod' }) method: RequestedRecoveryMethod;
  @ApiProperty() reason: string;
  @ApiProperty({ enum: ['pending', 'approved'], enumName: 'TwoFactorRecoveryRequestStatus' })
  status: 'pending' | 'approved';
  @ApiProperty() createdAt: Date;
  @ApiProperty({ description: 'Until when the request can be decided' }) expiresAt: Date;
  @ApiPropertyOptional({ nullable: true }) deciderId: number | null;
  @ApiPropertyOptional({ nullable: true }) decisionNote: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Until when the requester can issue the code' })
  approvalExpiresAt: Date | null;
}

export class ActiveRecoveryCodeDto {
  @ApiProperty() issuedAt: Date;
  @ApiProperty() expiresAt: Date;
}

export class RecoveryOverviewDto {
  @ApiProperty({ description: 'Whether the user has an authenticator app enabled' }) totpEnabled: boolean;
  @ApiProperty({ description: 'How many self-service recovery codes the user has left' })
  recoveryCodesRemaining: number;
  @ApiProperty({ description: 'Whether the user signs in through single sign-on (not recoverable here)' })
  ssoUser: boolean;
  @ApiProperty({ description: 'Whether recovery needs the approval of a second administrator' })
  privileged: boolean;
  @ApiProperty({ description: 'Whether the user is in the middle of a recovery (signed in with a recovery code)' })
  recoveryPending: boolean;
  @ApiProperty({ type: ActiveRecoveryCodeDto, nullable: true }) activeCode: ActiveRecoveryCodeDto | null;
  @ApiProperty({ type: RecoveryRequestDto, nullable: true }) pendingRequest: RecoveryRequestDto | null;
  @ApiProperty({ nullable: true, description: 'Recovery is refused until then: a password reset by email happened' })
  blockedUntil: Date | null;
  @ApiProperty({ nullable: true, description: 'Until then only the method in person is allowed' })
  inPersonOnlyUntil: Date | null;
  @ApiProperty({ description: 'Other administrators who could approve a request of the viewer' })
  eligibleApproverCount: number;
  @ApiProperty({ description: 'Whether the viewer may approve or reject the pending request' })
  canDecide: boolean;
  @ApiProperty({ description: 'Whether the viewer may issue the code of the approved request' })
  canIssueApproved: boolean;
}

export class IssueRecoveryResultDto {
  @ApiProperty({ enum: ['issued', 'approval_required'], enumName: 'TwoFactorRecoveryOutcome' })
  outcome: 'issued' | 'approval_required';
  @ApiPropertyOptional({ description: 'The one-time code. Returned only here, once.' }) code?: string;
  @ApiPropertyOptional() expiresAt?: Date;
  @ApiPropertyOptional({ type: RecoveryRequestDto }) request?: RecoveryRequestDto;
}

export class TwoFactorEnabledDto extends TwoFactorStatusDto {
  @ApiProperty({ description: 'The recovery codes. Shown only here, once.', type: [String] })
  recoveryCodes: string[];
  @ApiProperty({ description: 'Whether this confirmed a new authenticator app after an admin recovery' })
  recoveryCompleted: boolean;
}

export class RecoveryCodesDto {
  @ApiProperty({ type: [String], description: 'The new recovery codes. Shown only here, once.' })
  recoveryCodes: string[];
}
