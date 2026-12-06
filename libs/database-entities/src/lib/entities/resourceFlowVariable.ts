import { ResourceFlowVariableScope } from '@attraccess/application-models';
import {
  Column,
  Check,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Resource } from './resource.entity';
import { Flow } from './flow.entity';

import type { ResourceFlowVariableValueType } from '@attraccess/application-models';

export type { ResourceFlowVariableValueType };

@Entity()
@Index('IDX_resource_flow_variable_resource', ['resourceId'])
@Index('UQ_resource_flow_variable_global_key', ['key'], { unique: true, where: `"scope" = 'global'` })
@Index('UQ_resource_flow_variable_resource_key', ['resourceId', 'key'], {
  unique: true,
  where: `"scope" = 'resource'`,
})
@Index('UQ_resource_flow_variable_flow_key', ['flowId', 'key'], { unique: true, where: `"scope" = 'flow'` })
@Check(
  'CHK_resource_flow_variable_owner',
  `("scope" = 'global' AND "resourceId" IS NULL AND "flowId" IS NULL) OR ` +
    `("scope" = 'resource' AND "resourceId" IS NOT NULL AND "flowId" IS NULL) OR ` +
    `("scope" = 'flow' AND "resourceId" IS NULL AND "flowId" IS NOT NULL)`,
)
export class ResourceFlowVariable {
  @PrimaryGeneratedColumn()
  @ApiProperty({ description: 'Internal id', example: 1 })
  id!: number;

  @Column({ type: 'varchar' })
  @ApiProperty({ enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  scope!: ResourceFlowVariableScope;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({ description: 'Owning resource id, null when scope=global', nullable: true })
  resourceId!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({ description: 'Owning flow id, set when scope=flow', nullable: true, type: Number })
  flowId!: number | null;

  @Column({ type: 'varchar' })
  @ApiProperty({ description: 'Variable key' })
  key!: string;

  @Column({ type: 'text' })
  @ApiProperty({ description: 'JSON-stringified value' })
  value!: string;

  @Column({ type: 'varchar' })
  @ApiProperty({ description: 'Value JSON type tag' })
  valueType!: ResourceFlowVariableValueType;

  @CreateDateColumn({ type: 'timestamptz' })
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;

  @ManyToOne(() => Resource, (resource) => resource.flowVariables, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'resourceId' })
  resource!: Resource | null;

  @ManyToOne(() => Flow, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'flowId', foreignKeyConstraintName: 'FK_resource_flow_variable_flow' })
  flow!: Flow | null;
}
