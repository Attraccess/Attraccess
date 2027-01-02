import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Resource } from './resource.entity';
import { ResourceUsageLifecycleAttempt } from './resource-usage-lifecycle-attempt.entity';

type StateValue = string | number | boolean;

/**
 * One action a flow did on one part of a device, kept for the states it set. For each state the newest row counts. A
 * row written while a session starts or ends belongs to that attempt: it goes when the attempt is undone, and an older
 * row counts again.
 */
@Entity({ name: 'device_desired_state' })
@Index('IDX_device_desired_state_device', ['provider', 'deviceId', 'part'])
@Index('IDX_device_desired_state_attempt', ['attemptId'])
export class DeviceDesiredState {
  /** Grows with every row, so it also says which one is newer. */
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_device_desired_state' })
  id!: number;

  @Column({ type: 'text' })
  provider!: string;

  @Column({ type: 'text' })
  deviceId!: string;

  @Column({ type: 'text' })
  part!: string;

  @Column({ type: 'text' })
  action!: string;

  @Column({ type: 'jsonb' })
  arguments!: Record<string, unknown>;

  /** What the action set (`value: null`: what it ended). Null while the device could not be looked up. */
  @Column({ type: 'jsonb', nullable: true })
  effects!: { state: string; value: StateValue | null }[] | null;

  /** Only what the action switches off counts: the flow failed on a device that could not be reached. */
  @Column({ type: 'boolean', default: false })
  onlyOff!: boolean;

  /** The device said no. Counts only once the session ended all the same. */
  @Column({ type: 'boolean', default: false })
  refused!: boolean;

  /** The device was told. Otherwise it is told as soon as it can be reached. */
  @Column({ type: 'boolean', default: true })
  delivered!: boolean;

  @Column({ type: 'varchar', nullable: true })
  attemptId!: string | null;

  @ManyToOne(() => ResourceUsageLifecycleAttempt, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'attemptId', foreignKeyConstraintName: 'FK_device_desired_state_attempt' })
  attempt?: ResourceUsageLifecycleAttempt | null;

  /** The resource whose session or flow it was. */
  @Column({ type: 'integer', nullable: true })
  resourceId!: number | null;

  @ManyToOne(() => Resource, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'resourceId', foreignKeyConstraintName: 'FK_device_desired_state_resource' })
  resource?: Resource | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
