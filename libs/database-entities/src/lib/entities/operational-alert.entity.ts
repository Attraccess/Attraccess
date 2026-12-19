import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A persistent operational error a core module reported (ATT-1164), shared by every API instance. A row is `pending`
 * until the failure has lasted past its threshold, then `open` until the module resolves it; resolving deletes the
 * row, so a later failure starts over. Every transition is one conditional SQL statement on this row.
 */
@Entity()
@Index(['status', 'type'])
export class OperationalAlert {
  @PrimaryGeneratedColumn()
  id!: number;

  /** Stable identity, e.g. `sso.oidc.resync_failed:provider:12`. */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 200 })
  key!: string;

  /** The part of the key before the first `:`. */
  @Column({ type: 'varchar', length: 100 })
  type!: string;

  @Column({ type: 'varchar', length: 16 })
  severity!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @Column({ type: 'varchar', length: 16, default: 'global' })
  scope!: string;

  @Column({ type: 'varchar', length: 100 })
  requiredPermission!: string;

  @Column({ type: 'varchar', length: 100 })
  titleKey!: string;

  @Column({ type: 'jsonb', default: () => `'{}'` })
  titleParams!: Record<string, string | number>;

  @Column({ type: 'varchar', length: 100 })
  bodyKey!: string;

  @Column({ type: 'jsonb', default: () => `'{}'` })
  bodyParams!: Record<string, string | number>;

  @Column({ type: 'varchar', length: 300, nullable: true })
  link!: string | null;

  /** Already redacted. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  detail!: string | null;

  @Column({ type: 'integer' })
  minOccurrences!: number;

  @Column({ type: 'integer' })
  openAfterMs!: number;

  /** Failures of email itself (SMTP) are not sent by email. */
  @Column({ type: 'boolean', default: false })
  withoutEmail!: boolean;

  @Column({ type: 'timestamptz' })
  firstSeenAt!: Date;

  @Column({ type: 'timestamptz' })
  lastSeenAt!: Date;

  @Column({ type: 'integer', default: 1 })
  occurrenceCount!: number;

  @Column({ type: 'timestamptz', nullable: true })
  openedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastNotifiedAt!: Date | null;

  @Column({ type: 'integer', default: 0 })
  notificationCount!: number;

  /** For `instance` scope: the instances that reported the failure and have not resolved it, with when they last did. */
  @Column({ type: 'jsonb', default: () => `'{}'` })
  failingInstances!: Record<string, string>;
}
