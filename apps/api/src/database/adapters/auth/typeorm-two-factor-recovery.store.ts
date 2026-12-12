import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
} from '@attraccess/database-entities';
import { DataSource, In, IsNull, MoreThan, Repository } from 'typeorm';
import type {
  AdminCodeRecord,
  IdentityCheckRecord,
  NewRecoveryRequest,
  RecoveryRequestRecord,
  TwoFactorRecoveryStore,
  TwoFactorUserStateRecord,
} from '../../../users-and-auth/auth/two-factor-recovery/two-factor-recovery-store.port';

type UserStateColumn = 'passwordResetByEmailAt' | 'passwordSetByAdminAt' | 'adminCodeIssuedAt';

@Injectable()
export class TypeOrmTwoFactorRecoveryStore implements TwoFactorRecoveryStore {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TwoFactorRecoveryCode) private readonly codes: Repository<TwoFactorRecoveryCode>,
    @InjectRepository(TwoFactorAdminCode) private readonly adminCodes: Repository<TwoFactorAdminCode>,
    @InjectRepository(TwoFactorRecoveryRequest) private readonly requests: Repository<TwoFactorRecoveryRequest>,
    @InjectRepository(TwoFactorUserState) private readonly states: Repository<TwoFactorUserState>,
    @InjectRepository(TwoFactorIdentityCheck) private readonly checks: Repository<TwoFactorIdentityCheck>,
  ) {}

  async replaceRecoveryCodes(userId: number, hashes: string[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.delete(TwoFactorRecoveryCode, { userId });
      await manager.insert(
        TwoFactorRecoveryCode,
        hashes.map((codeHash) => ({ userId, codeHash })),
      );
    });
  }

  countUnusedRecoveryCodes(userId: number): Promise<number> {
    return this.codes.count({ where: { userId, usedAt: IsNull() } });
  }

  async consumeRecoveryCode(userId: number, hash: string, now: Date): Promise<boolean> {
    const result = await this.codes.update({ userId, codeHash: hash, usedAt: IsNull() }, { usedAt: now });
    return (result.affected ?? 0) === 1;
  }

  async deleteRecoveryCodes(userId: number): Promise<void> {
    await this.codes.delete({ userId });
  }

  async issueAdminCode(
    userId: number,
    hash: string,
    issuerId: number | null,
    issuedAt: Date,
    expiresAt: Date,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.delete(TwoFactorAdminCode, { userId });
      await manager.insert(TwoFactorAdminCode, {
        userId,
        codeHash: hash,
        issuerId,
        issuedAt,
        expiresAt,
        consumedAt: null,
      });
    });
  }

  async consumeAdminCode(userId: number, hash: string, now: Date): Promise<boolean> {
    const result = await this.adminCodes.update(
      { userId, codeHash: hash, consumedAt: IsNull(), expiresAt: MoreThan(now) },
      { consumedAt: now },
    );
    return (result.affected ?? 0) === 1;
  }

  async findActiveAdminCode(userId: number, now: Date): Promise<AdminCodeRecord | null> {
    const row = await this.adminCodes.findOne({ where: { userId, consumedAt: IsNull(), expiresAt: MoreThan(now) } });
    return row ? { userId, issuerId: row.issuerId, issuedAt: row.issuedAt, expiresAt: row.expiresAt } : null;
  }

  async getUserState(userId: number): Promise<TwoFactorUserStateRecord> {
    const row = await this.states.findOne({ where: { userId } });
    return {
      passwordResetByEmailAt: row?.passwordResetByEmailAt ?? null,
      passwordSetByAdminAt: row?.passwordSetByAdminAt ?? null,
      adminCodeIssuedAt: row?.adminCodeIssuedAt ?? null,
      recoveryPending: row?.recoveryPending ?? false,
    };
  }

  private async setStateColumn(userId: number, column: UserStateColumn, at: Date): Promise<void> {
    await this.states.upsert({ userId, [column]: at }, ['userId']);
  }

  markPasswordResetByEmail(userId: number, at: Date): Promise<void> {
    return this.setStateColumn(userId, 'passwordResetByEmailAt', at);
  }

  markPasswordSetByAdmin(userId: number, at: Date): Promise<void> {
    return this.setStateColumn(userId, 'passwordSetByAdminAt', at);
  }

  markAdminCodeIssued(userId: number, at: Date): Promise<void> {
    return this.setStateColumn(userId, 'adminCodeIssuedAt', at);
  }

  async setRecoveryPending(userId: number, pending: boolean): Promise<void> {
    await this.states.upsert({ userId, recoveryPending: pending }, ['userId']);
  }

  async createRequest(request: NewRecoveryRequest): Promise<RecoveryRequestRecord> {
    const saved = await this.requests.save(this.requests.create({ ...request, status: 'pending' }));
    return this.toRequest(saved);
  }

  async findRequest(id: number): Promise<RecoveryRequestRecord | null> {
    const row = await this.requests.findOne({ where: { id } });
    return row ? this.toRequest(row) : null;
  }

  async findOpenRequest(userId: number): Promise<RecoveryRequestRecord | null> {
    const row = await this.requests.findOne({
      where: { userId, status: In(['pending', 'approved']) },
      order: { id: 'DESC' },
    });
    return row ? this.toRequest(row) : null;
  }

  async decideRequest(
    id: number,
    decision: {
      status: 'approved' | 'rejected';
      deciderId: number;
      note: string;
      decidedAt: Date;
      approvalExpiresAt: Date | null;
    },
  ): Promise<boolean> {
    const result = await this.requests.update(
      { id, status: 'pending' },
      {
        status: decision.status,
        deciderId: decision.deciderId,
        decisionNote: decision.note,
        decidedAt: decision.decidedAt,
        approvalExpiresAt: decision.approvalExpiresAt,
      },
    );
    return (result.affected ?? 0) === 1;
  }

  async markRequestIssued(id: number): Promise<boolean> {
    const result = await this.requests.update({ id, status: 'approved' }, { status: 'issued' });
    return (result.affected ?? 0) === 1;
  }

  async cancelOpenRequests(userId: number): Promise<void> {
    await this.requests.update({ userId, status: In(['pending', 'approved']) }, { status: 'cancelled' });
  }

  async createIdentityCheck(check: IdentityCheckRecord): Promise<void> {
    await this.checks.insert({ ...check });
  }

  async findIdentityCheck(id: string): Promise<IdentityCheckRecord | null> {
    const row = await this.checks.findOne({ where: { id } });
    return row ? this.toCheck(row) : null;
  }

  async findArmedChecksAtReader(readerId: number, now: Date): Promise<IdentityCheckRecord[]> {
    const rows = await this.checks.find({ where: { readerId, status: 'armed', armedUntil: MoreThan(now) } });
    return rows.map((row) => this.toCheck(row));
  }

  async markIdentityCheckPassed(id: string, cardId: number, at: Date, now: Date): Promise<boolean> {
    const result = await this.checks.update(
      { id, status: 'armed', armedUntil: MoreThan(now) },
      { status: 'passed', cardId, passedAt: at },
    );
    return (result.affected ?? 0) === 1;
  }

  async consumeIdentityCheck(
    id: string,
    adminId: number,
    userId: number,
    notBefore: Date,
  ): Promise<IdentityCheckRecord | null> {
    const rows = (await this.checks
      .createQueryBuilder()
      .update(TwoFactorIdentityCheck)
      .set({ status: 'used' })
      .where(
        '"id" = :id AND "adminId" = :adminId AND "userId" = :userId AND "status" = \'passed\' AND "passedAt" > :notBefore',
        {
          id,
          adminId,
          userId,
          notBefore,
        },
      )
      .returning('*')
      .execute()) as { raw: TwoFactorIdentityCheck[] };
    const row = rows.raw[0];
    return row ? this.toCheck(row) : null;
  }

  async cancelIdentityCheck(id: string): Promise<void> {
    await this.checks.update({ id, status: 'armed' }, { armedUntil: new Date() });
  }

  private toRequest(row: TwoFactorRecoveryRequest): RecoveryRequestRecord {
    return {
      id: row.id,
      userId: row.userId,
      requesterId: row.requesterId,
      method: row.method as RecoveryRequestRecord['method'],
      reason: row.reason,
      readerId: row.readerId,
      cardId: row.cardId,
      status: row.status as RecoveryRequestRecord['status'],
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      deciderId: row.deciderId,
      decisionNote: row.decisionNote,
      decidedAt: row.decidedAt,
      approvalExpiresAt: row.approvalExpiresAt,
    };
  }

  private toCheck(row: TwoFactorIdentityCheck): IdentityCheckRecord {
    return {
      id: row.id,
      adminId: row.adminId,
      userId: row.userId,
      readerId: row.readerId,
      status: row.status as IdentityCheckRecord['status'],
      armedAt: row.armedAt,
      armedUntil: row.armedUntil,
      passedAt: row.passedAt,
      cardId: row.cardId,
    };
  }
}
