/** DI token for the {@link TwoFactorRecoveryStore}. */
export const TWO_FACTOR_RECOVERY_STORE = Symbol.for('attraccess.auth.two-factor-recovery-store');

export type RecoveryMethod = 'in_person' | 'card_tap' | 'server_cli';

export type RecoveryRequestStatus = 'pending' | 'approved' | 'rejected' | 'issued' | 'cancelled';

export interface RecoveryRequestRecord {
  id: number;
  userId: number;
  requesterId: number;
  method: Exclude<RecoveryMethod, 'server_cli'>;
  reason: string;
  readerId: number | null;
  cardId: number | null;
  status: RecoveryRequestStatus;
  createdAt: Date;
  expiresAt: Date;
  deciderId: number | null;
  decisionNote: string | null;
  decidedAt: Date | null;
  approvalExpiresAt: Date | null;
}

export type NewRecoveryRequest = Pick<
  RecoveryRequestRecord,
  'userId' | 'requesterId' | 'method' | 'reason' | 'readerId' | 'cardId' | 'expiresAt'
>;

/** The per-user recovery bookkeeping. All timestamps are null when nothing happened. */
export interface TwoFactorUserStateRecord {
  passwordResetByEmailAt: Date | null;
  passwordSetByAdminAt: Date | null;
  adminCodeIssuedAt: Date | null;
  recoveryPending: boolean;
}

export interface AdminCodeRecord {
  userId: number;
  issuerId: number | null;
  issuedAt: Date;
  expiresAt: Date;
}

export type IdentityCheckStatus = 'armed' | 'passed' | 'used';

export interface IdentityCheckRecord {
  id: string;
  adminId: number;
  userId: number;
  readerId: number;
  status: IdentityCheckStatus;
  armedAt: Date;
  armedUntil: Date;
  passedAt: Date | null;
  cardId: number | null;
}

/**
 * Where the recovery state of two-factor sign-in lives: self-service and admin-issued codes (hashes only), approval
 * requests, card-tap identity checks and the per-user bookkeeping. Every operation that spends something (a code, a
 * check, a request decision) is one conditional write, so exactly one of any number of concurrent callers wins.
 */
export interface TwoFactorRecoveryStore {
  /** Replaces all recovery codes of the user by the given hashes, atomically. */
  replaceRecoveryCodes(userId: number, hashes: string[]): Promise<void>;
  countUnusedRecoveryCodes(userId: number): Promise<number>;
  /** Marks the code used; false when it is unknown or already used. */
  consumeRecoveryCode(userId: number, hash: string, now: Date): Promise<boolean>;
  deleteRecoveryCodes(userId: number): Promise<void>;

  /** Stores the new code and removes the user's earlier unused ones, atomically. */
  issueAdminCode(userId: number, hash: string, issuerId: number | null, issuedAt: Date, expiresAt: Date): Promise<void>;
  /** Marks the code consumed; false when it is unknown, used or expired. */
  consumeAdminCode(userId: number, hash: string, now: Date): Promise<boolean>;
  findActiveAdminCode(userId: number, now: Date): Promise<AdminCodeRecord | null>;

  getUserState(userId: number): Promise<TwoFactorUserStateRecord>;
  markPasswordResetByEmail(userId: number, at: Date): Promise<void>;
  markPasswordSetByAdmin(userId: number, at: Date): Promise<void>;
  markAdminCodeIssued(userId: number, at: Date): Promise<void>;
  setRecoveryPending(userId: number, pending: boolean): Promise<void>;

  createRequest(request: NewRecoveryRequest): Promise<RecoveryRequestRecord>;
  findRequest(id: number): Promise<RecoveryRequestRecord | null>;
  /** The newest request of the user that is pending or approved. */
  findOpenRequest(userId: number): Promise<RecoveryRequestRecord | null>;
  /** Applies a decision while the request is still `pending`; false when it was decided meanwhile. */
  decideRequest(
    id: number,
    decision: {
      status: 'approved' | 'rejected';
      deciderId: number;
      note: string;
      decidedAt: Date;
      approvalExpiresAt: Date | null;
    },
  ): Promise<boolean>;
  /** Moves an `approved` request to `issued`; false when it was not approved any more. */
  markRequestIssued(id: number): Promise<boolean>;
  cancelOpenRequests(userId: number): Promise<void>;

  createIdentityCheck(check: IdentityCheckRecord): Promise<void>;
  findIdentityCheck(id: string): Promise<IdentityCheckRecord | null>;
  /** The armed, unexpired checks at a reader. */
  findArmedChecksAtReader(readerId: number, now: Date): Promise<IdentityCheckRecord[]>;
  markIdentityCheckPassed(id: string, cardId: number, at: Date, now: Date): Promise<boolean>;
  /** Uses the passed check up (once); false unless it is passed, belongs to admin and user, and was passed after `notBefore`. */
  consumeIdentityCheck(
    id: string,
    adminId: number,
    userId: number,
    notBefore: Date,
  ): Promise<IdentityCheckRecord | null>;
  cancelIdentityCheck(id: string): Promise<void>;
}
