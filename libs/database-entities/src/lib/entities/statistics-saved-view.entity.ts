import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index, CreateDateColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * One saved filter configuration of the statistics page, private to its user. Ids only: no names of people or
 * resources, and deleted ones stay, so the view never becomes broader than it was saved.
 */
@Entity()
@Index('IDX_statistics_saved_view_user_name', ['userId', 'nameKey'], { unique: true })
@Index('IDX_statistics_saved_view_user_start', ['userId'], { unique: true, where: '"isStartView"' })
export class StatisticsSavedView {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @Column({ type: 'text' })
  name!: string;

  /** The name as compared with others: in lower case and one Unicode form, as names are unique per user ignoring case. */
  @Column({ type: 'text' })
  nameKey!: string;

  /** A named range such as `lastMonth` stays relative; `custom` uses the two days. */
  @Column({ type: 'text' })
  period!: string;

  /** Calendar day (YYYY-MM-DD) without a time zone, for a custom range. */
  @Column({ type: 'text', nullable: true })
  startDate!: string | null;

  @Column({ type: 'text', nullable: true })
  endDate!: string | null;

  @Column({ type: 'jsonb' })
  userIds!: number[];

  @Column({ type: 'jsonb' })
  resourceIds!: number[];

  @Column({ type: 'integer', nullable: true })
  groupId!: number | null;

  @Column({ type: 'integer', nullable: true })
  maxSessionHours!: number | null;

  @Column({ type: 'boolean', default: false })
  isStartView!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_statistics_saved_view_user' })
  user!: User;
}
