import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Resource } from './resource.entity';
import { FormSubmission } from './form';
import { BillingTransactionItem } from './billing-transaction-item.entity';

export type LifecycleBillingItem = Pick<
  BillingTransactionItem,
  'name' | 'description' | 'externalReference' | 'unitPrice' | 'quantity'
> & { usageId: number };

/** A reservation, never a completed usage or bill. Interrupted attempts are aborted, not replayed. */
@Entity()
@Index('IDX_resource_usage_lifecycle_attempt_resource', ['resourceId'])
@Index('IDX_resource_usage_lifecycle_attempt_candidate', ['candidateUsageId'], { unique: true })
@Index('IDX_resource_usage_lifecycle_attempt_previous', ['previousUsageId'], { unique: true })
export class ResourceUsageLifecycleAttempt {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'integer' })
  resourceId!: number;

  @ManyToOne(() => Resource, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'resourceId' })
  resource!: Resource;

  @Column({ type: 'varchar' })
  kind!: 'start' | 'end' | 'takeover' | 'project-switch' | 'project-reassign';

  @Column({ type: 'integer', nullable: true })
  candidateUsageId!: number | null;

  @Column({ type: 'integer', nullable: true })
  previousUsageId!: number | null;

  @Column({ type: 'timestamptz' })
  transitionTime!: Date;

  @Column({ type: 'jsonb' })
  formSubmissions!: FormSubmission[];

  @Column({ type: 'jsonb' })
  billingItems!: LifecycleBillingItem[];

  /**
   * By Companion device ID: the lock state its flow asked of an iPad, `at` in seconds. It becomes the state of the iPad
   * when the change commits, and is gone with the attempt when it does not.
   */
  @Column({ type: 'jsonb', default: {} })
  companionLocks!: Record<string, { locked: boolean; at: number }>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
