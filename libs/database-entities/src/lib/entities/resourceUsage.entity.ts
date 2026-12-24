import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { Exclude } from 'class-transformer';

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { BillingTransaction } from './billing-transaction.entity';

import { FormSubmission } from './form';

import { Project } from './project';

import { Resource } from './resource.entity';

import { ProjectSwitchCharging, ResourceUsageAction } from '@attraccess/application-models';

import { User } from './user.entity';

@Index('IDX_resource_usage_resourceId', ['resourceId'])
@Index('IDX_resource_usage_endTime', ['endTime'])
@Index('IDX_resource_usage_userId', ['userId'])
@Index('IDX_resource_usage_resourceId_endTime', ['resourceId', 'endTime'])
@Index('IDX_resource_usage_pending_resource_user', ['resourceId', 'userId'], {
  unique: true,
  where: '"lifecyclePending" = true AND "endTime" IS NULL',
})
@Index('IDX_resource_usage_auto_end_at', ['autoEndAt'], {
  where: '"autoEndAt" IS NOT NULL AND "endTime" IS NULL',
})
@Index('IDX_resource_usage_previous_usage', ['previousUsageId'], { unique: true })
// The newest ended session of a resource: door actions are ended rows too and must not be walked through.
@Index('IDX_resource_usage_ended_sessions', ['resourceId', 'endTime', 'id'], {
  where: `"usageAction" = 'usage' AND "endTime" IS NOT NULL AND "lifecyclePending" = false`,
})
@Entity()
export class ResourceUsage {
  @Column({ type: 'bigint', nullable: true })
  @ApiProperty({
    description: 'Snapshot of the session-duration rate when this usage session started',
    required: false,
    nullable: true,
  })
  sessionDurationCreditsPerMinute!: number | null;

  @Column({ type: 'bigint', nullable: true })
  @ApiProperty({
    description: 'Snapshot of the attributable-operating-duration rate when this usage session started',
    required: false,
    nullable: true,
  })
  operatingDurationCreditsPerMinute!: number | null;

  @Column({ type: 'bigint', nullable: true })
  @ApiProperty({
    description: 'Fixed usage fee snapshotted at session start; null for legacy sessions',
    nullable: true,
    required: false,
  })
  creditsPerUsage!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'User billing percentage snapshotted at session start; null for legacy sessions',
    nullable: true,
    required: false,
  })
  billingFactor!: number | null;

  @Column({ type: 'jsonb', nullable: true })
  @ApiProperty({
    type: [Object],
    nullable: true,
    required: false,
  })
  meterRates!:
    { meterId: number; name: string; creditsPerUnit: number; allocation?: 'shared' | 'per-session' }[] | null;

  @Column({ type: 'float', nullable: true })
  @ApiProperty({
    description: 'Operating duration attributed to this usage session in minutes',
    required: false,
    nullable: true,
  })
  attributedOperatingDurationInMinutes!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  @ApiProperty({
    description:
      'When the server ends this session automatically. Fixed when the session starts and only raised by an extension. Null means no automatic end.',
    type: Date,
    required: false,
    nullable: true,
  })
  autoEndAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  @ApiProperty({
    description:
      'The latest the automatic end may be extended to: the session start plus the maximum session time the machine had then. Null when the machine had no maximum (the 30 day limit still applies).',
    type: Date,
    required: false,
    nullable: true,
  })
  maxAutoEndAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'The duration estimate the user gave when starting the session, in minutes. Kept for history.',
    example: 120,
    required: false,
    nullable: true,
    type: Number,
  })
  estimatedDurationMinutes!: number | null;

  /** The smallest "ending soon" offset already warned about for the current deadline; null when none was sent. */
  @Column({ type: 'integer', nullable: true })
  autoEndWarnedOffsetMinutes!: number | null;

  @PrimaryGeneratedColumn()
  @ApiProperty({
    description: 'The unique identifier of the resource usage',
    example: 1,
  })
  id!: number;

  @Column({ type: 'simple-enum', enum: ResourceUsageAction })
  @ApiProperty({
    description: 'The type of usage',
    example: ResourceUsageAction.Usage,
    enum: ResourceUsageAction,
    enumName: 'ResourceUsageAction',
  })
  usageAction!: ResourceUsageAction;

  @Column({
    type: 'integer',
  })
  @ApiProperty({
    description: 'The ID of the resource being used',
    example: 1,
  })
  resourceId!: number;

  @Column({ nullable: true, type: 'integer' })
  @ApiProperty({
    description: 'The ID of the user using the resource (null if user was deleted)',
    example: 1,
    required: false,
  })
  userId!: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When the usage session started',
  })
  startTime!: Date;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'Notes provided when starting the session',
    example: 'Starting prototype development for client XYZ',
    required: false,
  })
  startNotes!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  @ApiProperty({
    description: 'When the usage session ended',
    required: false,
  })
  endTime!: Date | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'Notes provided when ending the session',
    example: 'Completed initial prototype, material usage: 500g',
    required: false,
  })
  endNotes!: string | null;

  @ManyToOne(() => Resource, (resource) => resource.usages, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'resourceId' })
  @ApiProperty({
    description: 'The resource being used',
    type: () => Resource,
    required: false,
  })
  resource!: Resource;

  @ManyToOne(() => User, (user) => user.resourceUsages, { nullable: true })
  @JoinColumn({ name: 'userId' })
  @ApiProperty({
    description: 'The user who used the resource',
    required: false,
    type: () => User,
  })
  user!: User | null;

  @Column({
    generatedType: 'STORED',
    asExpression: `CASE
      WHEN "endTime" IS NULL THEN -1
      ELSE EXTRACT(EPOCH FROM ("endTime" - "startTime")) / 60.0
    END`,
    insert: false,
    update: false,
    type: 'float',
  })
  @ApiProperty({
    description: 'The duration of the usage session in minutes',
    example: 120,
  })
  usageInMinutes!: number;

  @OneToOne(() => BillingTransaction, (billingTransaction) => billingTransaction.resourceUsage, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  billingTransaction!: BillingTransaction | null;

  @Column({ nullable: true, type: 'integer' })
  @ApiProperty({
    description: 'The ID of the project this usage session belongs to',
    example: 1,
    required: false,
  })
  projectId!: number | null;

  @ManyToOne(() => Project, (project) => project.resourceUsages, { nullable: true })
  @JoinColumn({ name: 'projectId' })
  @ApiProperty({
    description: 'The project this usage session belongs to',
    required: false,
    type: () => Project,
  })
  project!: Project | null;

  @OneToMany(() => FormSubmission, (formSubmission) => formSubmission.resourceUsage)
  @ApiProperty({
    description: 'The form submissions that belong to this resource usage',
    type: () => FormSubmission,
    isArray: true,
  })
  formSubmissions!: FormSubmission[];

  @Column({ type: 'boolean', default: false })
  @ApiProperty({ description: 'Whether the resource usage is finalized' })
  isFinalized!: boolean;

  /** A continuation links to the part of the session it continues after a project switch. */
  @Column({ nullable: true, type: 'integer' })
  @ApiProperty({
    description: 'The previous part of this session, when this part started with a project switch',
    required: false,
    nullable: true,
    type: Number,
  })
  previousUsageId!: number | null;

  @ManyToOne(() => ResourceUsage, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'previousUsageId', foreignKeyConstraintName: 'FK_resource_usage_previous_usage' })
  previousUsage!: ResourceUsage | null;

  /** The charging mode in effect at the switch that created this part; frozen like the prices. */
  @Column({ nullable: true, type: 'varchar' })
  projectSwitchCharging!: ProjectSwitchCharging | null;

  /** On a continuation, when the session it continues started; `startTime` is when this part started. */
  @Column({ type: 'timestamptz', nullable: true })
  @ApiProperty({
    description: 'When the session started that this record continues after a project switch; null otherwise',
    type: Date,
    required: false,
    nullable: true,
  })
  sessionStartTime!: Date | null;

  /** How the session ended (`user`, `takeover`, `auto_end`, …); published by the SCADA feed. Null on older rows. */
  @Column({ type: 'varchar', nullable: true, select: false })
  @ApiHideProperty()
  @Exclude()
  endReason!: string | null;

  /** Tries to end the session that failed because of the machine's device (ATT-1760); a continuation keeps the count. */
  @Column({ type: 'integer', default: 0, select: false })
  @ApiHideProperty()
  @Exclude()
  failedEndCount!: number;

  /** Internal lifecycle reservation; excluded from public usage and duration calculations. */
  @Column({ type: 'boolean', default: false })
  lifecyclePending!: boolean;

  @Column({ nullable: true, type: 'integer' })
  @ApiProperty({
    description: 'The ID of the supervisor who supervised this session (null if unsupervised or supervisor deleted)',
    example: 1,
    required: false,
    nullable: true,
  })
  supervisorUserId!: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'supervisorUserId' })
  @ApiProperty({
    description: 'The supervisor who supervised this session',
    required: false,
    type: () => User,
  })
  supervisorUser!: User | null;
}
