import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity';

/** A self-service recovery code of a user (ATT-1471). Only the hash is stored; a used code keeps its row. */
@Entity('two_factor_recovery_code')
@Index(['userId', 'codeHash'], { unique: true })
export class TwoFactorRecoveryCode {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @Column({ type: 'varchar', length: 64 })
  codeHash!: string;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;
}

/** The single-use code an administrator (or the server CLI) issued to sign in without the authenticator app. */
@Entity('two_factor_admin_code')
@Index(['userId', 'codeHash'], { unique: true })
export class TwoFactorAdminCode {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @Column({ type: 'varchar', length: 64 })
  codeHash!: string;

  /** Null when the server CLI issued the code. */
  @Column({ type: 'integer', nullable: true })
  issuerId!: number | null;

  @Column({ type: 'timestamptz' })
  issuedAt!: Date;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  consumedAt!: Date | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;
}

/** A request for a recovery code of a privileged account that a second administrator has to approve. */
@Entity('two_factor_recovery_request')
@Index(['userId', 'status'])
export class TwoFactorRecoveryRequest {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @Column({ type: 'integer' })
  requesterId!: number;

  /** 'in_person' | 'card_tap' */
  @Column({ type: 'varchar', length: 16 })
  method!: string;

  @Column({ type: 'varchar', length: 500 })
  reason!: string;

  @Column({ type: 'integer', nullable: true })
  readerId!: number | null;

  @Column({ type: 'integer', nullable: true })
  cardId!: number | null;

  /** 'pending' | 'approved' | 'rejected' | 'issued' | 'cancelled' */
  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'integer', nullable: true })
  deciderId!: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvalExpiresAt!: Date | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;
}

/** Recovery bookkeeping of a user: the 7-day password-reset rules and the open recovery session flag. */
@Entity('two_factor_user_state')
export class TwoFactorUserState {
  @PrimaryColumn({ type: 'integer' })
  userId!: number;

  @Column({ type: 'timestamptz', nullable: true })
  passwordResetByEmailAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  passwordSetByAdminAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  adminCodeIssuedAt!: Date | null;

  /** Set when an admin code was redeemed; cleared when a new authenticator app is confirmed. */
  @Column({ type: 'boolean', default: false })
  recoveryPending!: boolean;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;
}

/** An administrator's card-tap identity check of a user at a reader. Valid in the database for every API instance. */
@Entity('two_factor_identity_check')
@Index(['readerId', 'status'])
export class TwoFactorIdentityCheck {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ type: 'integer' })
  adminId!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @Column({ type: 'integer' })
  readerId!: number;

  /** 'armed' | 'passed' | 'used' */
  @Column({ type: 'varchar', length: 8 })
  status!: string;

  @Column({ type: 'timestamptz' })
  armedAt!: Date;

  @Column({ type: 'timestamptz' })
  armedUntil!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  passedAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  cardId!: number | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;
}
