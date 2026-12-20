import {
  Check,
  Entity,
  Column,
  CreateDateColumn,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VirtualColumn,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Exclude } from 'class-transformer';
import { ResourceFlowNode } from './resourceFlowNode';
import { ResourceFlowEdge } from './resourceFlowEdge';
import { Resource } from './resource.entity';

import type {
  FlowCanvasInput,
  FlowEditLease,
  FlowEditorMode,
  FlowScope,
  StoppedFlowRecord,
} from '@attraccess/application-models';

export type { FlowScope };

/**
 * A named flow: one of a resource's flows (`scope` resource, `resourceId` set) or a global flow (`scope` global,
 * `resourceId` NULL). Its nodes and edges point here through `flowId` and carry a copy of `resourceId`.
 */
@Entity()
@Index('IDX_flow_resource', ['resourceId'])
@Check(
  'CHK_flow_owner',
  `("scope" = 'resource' AND "resourceId" IS NOT NULL) OR ("scope" = 'global' AND "resourceId" IS NULL)`,
)
export class Flow {
  @PrimaryGeneratedColumn()
  @ApiProperty({ description: 'The unique identifier of the flow', example: 1 })
  id!: number;

  @Column({ type: 'varchar' })
  @ApiProperty({ description: 'The name of the flow', example: 'Notify on starts' })
  name!: string;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({ description: 'Optional description of what the flow does', nullable: true, type: String })
  description!: string | null;

  @Column({ type: 'boolean', default: true })
  @ApiProperty({ description: 'Disabled flows never run', example: true })
  enabled!: boolean;

  @Column({ type: 'varchar', default: 'advanced' })
  @ApiProperty({
    description: 'How the flow is edited: with the wizard (simple) or on the canvas (advanced)',
    enum: ['simple', 'advanced'],
    example: 'simple',
  })
  editorMode!: FlowEditorMode;

  @Column({ type: 'varchar', default: 'global' })
  @ApiProperty({ description: 'The kind of flow', enum: ['resource', 'global'], example: 'global' })
  scope!: FlowScope;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'The resource a resource flow belongs to; null for global flows',
    nullable: true,
    type: Number,
  })
  resourceId!: number | null;

  @ManyToOne(() => Resource, (resource) => resource.flows, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'resourceId', foreignKeyConstraintName: 'FK_flow_resource' })
  resource!: Resource | null;

  /**
   * Set while the flow waits for its repair; it has no nodes then and never runs. It holds the whole old canvas,
   * encrypted, so it is only loaded when it is selected by name; `stoppedInfo` is enough for everything else.
   */
  @Column({ type: 'jsonb', nullable: true, select: false })
  @Exclude()
  stopped!: StoppedFlowRecord | null;

  /** `stopped` without the canvas; read only. */
  @VirtualColumn({ type: 'jsonb', query: (alias) => `SELECT ${alias}."stopped" - 'canvas'` })
  @Exclude()
  stoppedInfo!: Omit<StoppedFlowRecord, 'canvas'> | null;

  /**
   * While set and in the future, someone edits the flow: it is paused (no trigger starts it) until then. The editor
   * renews it; it is never cleared by a restart, it simply runs out.
   */
  @Column({ type: 'timestamptz', nullable: true })
  @Exclude()
  editLeaseUntil!: Date | null;

  /** Who edits the flow and the test they armed; meaningful only while `editLeaseUntil` is in the future. */
  @Column({ type: 'jsonb', nullable: true })
  @Exclude()
  editLease!: FlowEditLease | null;

  /** The unsaved canvas the armed test runs; never the flow's saved canvas. Only loaded when selected by name. */
  @Column({ type: 'jsonb', nullable: true, select: false })
  @Exclude()
  editTestDraft!: FlowCanvasInput | null;

  @CreateDateColumn({ type: 'timestamptz' })
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;

  @OneToMany(() => ResourceFlowNode, (node) => node.flow)
  nodes!: ResourceFlowNode[];

  @OneToMany(() => ResourceFlowEdge, (edge) => edge.flow)
  edges!: ResourceFlowEdge[];
}
