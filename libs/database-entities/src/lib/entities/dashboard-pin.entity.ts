import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import type { DashboardPinItemType, DashboardPinSize } from '@attraccess/application-models';
import { User } from './user.entity';

/** One entry on a user's personal dashboard: a page path, resource, saved statistics view or widget, in the user's order. */
@Entity()
@Index('IDX_dashboard_pin_user_position', ['userId', 'position'], { unique: true })
@Index('IDX_dashboard_pin_user_item', ['userId', 'itemType', 'itemId'], { unique: true })
export class DashboardPin {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  userId!: number;

  @Column({ type: 'text' })
  itemType!: DashboardPinItemType;

  /** The route path of a page pin, the decimal id of a resource or saved statistics view pin, or the id of a widget pin. */
  @Column({ type: 'text' })
  itemId!: string;

  @Column({ type: 'integer' })
  position!: number;

  /** The tile size the user chose. Null shows the item's default size. */
  @Column({ type: 'text', nullable: true })
  size!: DashboardPinSize | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;
}
