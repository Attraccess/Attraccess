import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * One entry of a user's notification centre (ATT-1164): every notification dispatched to the user, whatever their
 * channel preferences, stored in their language. A system alert keeps one entry per user while it is open
 * (`alertKey` set, `resolvedAt` null); reminders update it, resolving stamps `resolvedAt`.
 */
@Entity()
@Index(['userId', 'createdAt'])
@Index(['userId', 'alertKey'], { unique: true, where: '"alertKey" IS NOT NULL AND "resolvedAt" IS NULL' })
@Index(['createdAt'])
@Index('IDX_user_notification_unread', ['userId'], { where: '"readAt" IS NULL' })
export class UserNotification {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'varchar', length: 150 })
  category!: string;

  @Column({ type: 'varchar', length: 500 })
  title!: string;

  @Column({ type: 'text' })
  body!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  url!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'info' })
  severity!: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt!: Date;

  /** When the entry last changed (a reminder of an open alert); the list is ordered by it. */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  updatedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  alertKey!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;
}
