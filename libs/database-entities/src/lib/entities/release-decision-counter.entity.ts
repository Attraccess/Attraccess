import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Resource } from './resource.entity';
import { User } from './user.entity';

/** How often a resource was released or refused, per reason. Incremented atomically; shared by all API instances. */
@Entity('release_decision_counter')
export class ReleaseDecisionCounter {
  @PrimaryColumn({ type: 'integer' })
  resourceId!: number;

  @PrimaryColumn({ type: 'varchar' })
  outcome!: string;

  /** A denial reason; empty for granted attempts. */
  @PrimaryColumn({ type: 'varchar' })
  reason!: string;

  @Column({ type: 'bigint', default: 0 })
  count!: string;

  @Column({ type: 'timestamptz' })
  lastAt!: Date;

  @Column({ type: 'integer', nullable: true })
  lastUserId!: number | null;

  @ManyToOne(() => Resource, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'resourceId' })
  resource?: Resource;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lastUserId' })
  lastUser?: User | null;
}
