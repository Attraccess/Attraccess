import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export type DevicePictureStatus = 'pending' | 'ok' | 'none' | 'error';

/**
 * One product picture or logo a provider handed over, shared by every device that names it, and how asking for it went.
 */
@Entity({ name: 'device_picture' })
export class DevicePicture {
  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_picture' })
  provider!: string;

  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_picture' })
  kind!: 'product' | 'logo';

  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_picture' })
  key!: string;

  @Column({ type: 'text', default: 'pending' })
  status!: DevicePictureStatus;

  /** The stored file; null when there is none. It stays while a newer answer is awaited. */
  @Column({ type: 'text', nullable: true })
  filename!: string | null;

  /** The plugin version that was asked; empty for Attraccess itself. */
  @Column({ type: 'text', default: '' })
  version!: string;

  /** Errors in a row. */
  @Column({ type: 'integer', default: 0 })
  failures!: number;

  @Column({ type: 'timestamptz', nullable: true })
  retryAt!: Date | null;

  /** One API instance is asking until then. */
  @Column({ type: 'timestamptz', nullable: true })
  claimedUntil!: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
