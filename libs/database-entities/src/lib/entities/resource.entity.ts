import { ApiProperty } from '@nestjs/swagger';

import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinTable,
  ManyToMany,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  JoinColumn,
  ManyToOne,
} from 'typeorm';

import {
  AutoIntroductionTarget,
  DocumentationType,
  FailedSessionEndAction,
  ResourceType,
  SupervisionMode,
} from '@attraccess/application-models';

import { Attractap } from './attractap.entity';

import { Form } from './form';

import { ResourceBillingConfiguration } from './resource-billing-configuration.entity';

import { ResourceMaintenanceSchedule } from './resource-maintenance-schedule.entity';

import { ResourceOperatingInterval } from './resource-operating-interval.entity';

import { ResourceMaintenance } from './resource.maintenance';

import { ResourceFlowEdge } from './resourceFlowEdge';

import { ResourceFlowNode } from './resourceFlowNode';
import { Flow } from './flow.entity';

import { ResourceFlowVariable } from './resourceFlowVariable';

import { ResourceGroup } from './resourceGroup.entity';

import { ResourceIntroducer } from './resourceIntroducer.entity';

import { ResourceIntroduction } from './resourceIntroduction.entity';

import { ResourceUsage } from './resourceUsage.entity';

@Entity()
export class Resource {
  @Column({ type: 'boolean', default: false })
  @ApiProperty({
    description: 'Whether this resource allows overtaking by the next user without the prior user ending their session',
    example: false,
    default: false,
  })
  allowTakeOver!: boolean;

  @Column({ type: 'boolean', default: true })
  @ApiProperty({
    description:
      'Whether the web app and Attractap readers ask "Is the machine OK?" before a user ends their own session (needs the maintenance license module). Never enforced by the server.',
    example: true,
    default: true,
  })
  askMaintenanceCheckOnSessionEnd!: boolean;

  @Column({ type: 'varchar', default: FailedSessionEndAction.REQUEST_MAINTENANCE })
  @ApiProperty({
    description:
      'What happens when the second try to end a session fails too because the device does not do its part (needs the maintenance license module).',
    enum: FailedSessionEndAction,
    default: FailedSessionEndAction.REQUEST_MAINTENANCE,
  })
  failedSessionEndAction!: FailedSessionEndAction;

  @Column({ type: 'integer', default: 60 })
  @ApiProperty({
    description:
      'Seconds a health problem must last before maintainers are notified (email and in-app). 0 notifies immediately. The health state itself changes immediately.',
    example: 60,
    default: 60,
    type: Number,
  })
  healthNotificationGracePeriodSeconds!: number;

  @Column({ type: 'integer', default: 1 })
  @ApiProperty({
    description:
      'Maximum number of people who can have an active session on this machine at the same time (machines only, 1-1000)',
    example: 1,
    default: 1,
    minimum: 1,
    maximum: 1000,
  })
  maxParallelSessions!: number;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description:
      'Longest a session on this machine may run, in minutes (1-43200). The server ends a session that reaches it. Null means no limit. Machines only; applies to sessions started afterwards.',
    example: 480,
    required: false,
    nullable: true,
    type: Number,
    minimum: 1,
    maximum: 43200,
  })
  maxSessionDurationMinutes!: number | null;

  @Column({ type: 'boolean', default: false })
  @ApiProperty({
    description:
      'Whether starting a session on this machine requires the user to say how long they will use it at most. The machine stops automatically when that time is up. Machines only.',
    example: false,
    default: false,
  })
  requireSessionDurationEstimate!: boolean;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description:
      'The estimate used for a start from a reader that cannot ask for one, when an estimate is required and no maximum session time is set (1-43200). Null means 60 minutes.',
    example: 60,
    required: false,
    nullable: true,
    type: Number,
    minimum: 1,
    maximum: 43200,
  })
  defaultSessionDurationEstimateMinutes!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description:
      'Days after a user was trained on this resource before retraining is required. Null disables the age-based trigger.',
    example: 365,
    required: false,
    nullable: true,
  })
  retrainingMaxAgeDays!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description:
      'Days a user may go without using this resource before retraining is required. Null disables the inactivity trigger.',
    example: 180,
    required: false,
    nullable: true,
  })
  retrainingMaxInactivityDays!: number | null;

  @Column({ type: 'boolean', default: false })
  @ApiProperty({
    description: 'Whether to block resource access once retraining is due until the user is retrained',
    example: false,
    default: false,
  })
  retrainingBlocksAccess!: boolean;

  @Column({
    type: 'simple-enum',
    enum: SupervisionMode,
    default: SupervisionMode.INTRODUCTION_REQUIRED,
  })
  @ApiProperty({
    description: 'Controls who may start a usage session on this resource',
    enum: SupervisionMode,
    enumName: 'SupervisionMode',
    example: SupervisionMode.INTRODUCTION_REQUIRED,
    default: SupervisionMode.INTRODUCTION_REQUIRED,
  })
  supervisionMode!: SupervisionMode;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description:
      'Automatically create an introduction after this many supervised sessions. Null disables auto-promotion.',
    example: 3,
    required: false,
    nullable: true,
  })
  supervisedUsagesUntilIntroduction!: number | null;

  @Column({ type: 'simple-enum', enum: AutoIntroductionTarget, nullable: true })
  @ApiProperty({
    description: 'Target of the auto-created introduction once the supervised-usage threshold is reached',
    enum: AutoIntroductionTarget,
    enumName: 'AutoIntroductionTarget',
    example: AutoIntroductionTarget.RESOURCE,
    required: false,
    nullable: true,
  })
  autoIntroductionTarget!: AutoIntroductionTarget | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'The group the auto-introduction targets when autoIntroductionTarget is GROUP',
    example: 1,
    required: false,
    nullable: true,
  })
  autoIntroductionGroupId!: number | null;

  @ManyToOne(() => ResourceGroup, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'autoIntroductionGroupId' })
  @ApiProperty({
    description: 'The group the auto-introduction targets when autoIntroductionTarget is GROUP',
    type: () => ResourceGroup,
    required: false,
    nullable: true,
  })
  autoIntroductionGroup!: ResourceGroup | null;

  @PrimaryGeneratedColumn()
  @ApiProperty({
    description: 'The unique identifier of the resource',
    example: 1,
  })
  id!: number;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The name of the resource',
    example: '3D Printer',
  })
  name!: string;

  @Column({ type: 'simple-enum', enum: ResourceType })
  @ApiProperty({
    description: 'The type of the resource',
    example: ResourceType.Machine,
    enum: ResourceType,
    enumName: 'ResourceType',
  })
  type!: ResourceType;

  @Column({ type: 'boolean', default: false })
  @ApiProperty({
    description: '(only for doors) wheter the door needs seperate actions for unlocking and unlatching',
    example: false,
    default: false,
  })
  separateUnlockAndUnlatch!: boolean | null;

  @Column({ type: 'boolean', default: false })
  @ApiProperty({
    description:
      '(only for doors) whether the door is access only: its only action is Open (stored as a door unlock); lock and unlatch are refused',
    example: false,
    default: false,
  })
  accessOnly!: boolean;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'A detailed description of the resource',
    example: 'Prusa i3 MK3S+ 3D printer with 0.4mm nozzle',
    required: false,
  })
  description!: string | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'The filename of the resource image',
    example: '1234567890_abcdef.jpg',
    required: false,
  })
  imageFilename!: string | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'The type of documentation (markdown or url)',
    enum: DocumentationType,
    required: false,
    example: DocumentationType.MARKDOWN,
    enumName: 'DocumentationType',
  })
  documentationType!: DocumentationType | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'Markdown content for resource documentation',
    required: false,
    example: '# Resource Documentation\n\nThis is a markdown documentation for the resource.',
  })
  documentationMarkdown!: string | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'URL to external documentation',
    required: false,
    example: 'https://example.com/documentation',
  })
  documentationUrl!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  @ApiProperty({
    description: 'Custom metadata key-value pairs configured for this resource',
    required: false,
    type: Object,
    example: {
      location: 'lab-1',
      template: 'door-access',
    },
    additionalProperties: true,
  })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When the resource was created',
  })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When the resource was last updated',
  })
  updatedAt!: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When the resource was deleted',
    nullable: true,
  })
  deletedAt!: Date | null;

  @OneToMany(() => ResourceIntroduction, (introduction) => introduction.resource)
  introductions!: ResourceIntroduction[];

  @OneToMany(() => ResourceUsage, (usage) => usage.resource)
  usages!: ResourceUsage[];

  @OneToMany(() => ResourceOperatingInterval, (interval) => interval.resource)
  operatingIntervals!: ResourceOperatingInterval[];

  @OneToMany(() => Flow, (flow) => flow.resource)
  flows!: Flow[];

  @OneToMany(() => ResourceFlowNode, (node) => node.resource)
  flowNodes!: ResourceFlowNode[];

  @OneToMany(() => ResourceFlowEdge, (edge) => edge.resource)
  flowEdges!: ResourceFlowEdge[];

  @OneToMany(() => ResourceFlowVariable, (variable) => variable.resource)
  flowVariables!: ResourceFlowVariable[];

  @OneToMany(() => ResourceIntroducer, (introducer) => introducer.resource)
  introducers!: ResourceIntroducer[];

  @ManyToMany(() => ResourceGroup, (group) => group.resources)
  @JoinTable()
  @ApiProperty({
    description: 'The groups the resource belongs to',
    type: ResourceGroup,
    isArray: true,
  })
  groups!: ResourceGroup[];

  @ManyToMany(() => Attractap, (reader) => reader.resources)
  attractapReaders!: Attractap[];

  @OneToMany(() => ResourceMaintenance, (maintenance) => maintenance.resource)
  maintenances!: ResourceMaintenance[];

  @OneToMany(() => ResourceMaintenanceSchedule, (schedule) => schedule.resource)
  maintenanceSchedules!: ResourceMaintenanceSchedule[];

  @OneToMany(() => ResourceBillingConfiguration, (configuration) => configuration.resource)
  billingConfigurations!: ResourceBillingConfiguration[];

  @OneToMany(() => Form, (form) => form.resource)
  @ApiProperty({ description: 'The forms attached to the resource', type: () => Form, isArray: true })
  forms!: Form[];
}
