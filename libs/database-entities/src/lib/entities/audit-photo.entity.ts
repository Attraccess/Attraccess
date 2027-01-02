import type { AuditPhotoReason, AuditPhotoState, PinPhotoCamera } from '@attraccess/application-models';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A photo of an audit entry, or why there is none. Apart from `audit_log`, whose rows never change: the photo arrives
 * after its entry. The file is in a private directory. Entry, row and file are deleted together.
 */
@Entity()
@Index('IDX_audit_photo_upload_token', ['uploadTokenHash'], { unique: true })
@Index('IDX_audit_photo_device', ['deviceId', 'recordedAt'])
export class AuditPhoto {
  /** Of the audit entry. */
  @PrimaryColumn({ type: 'varchar', primaryKeyConstraintName: 'PK_audit_photo' })
  operationId!: string;

  @PrimaryColumn({ type: 'varchar', primaryKeyConstraintName: 'PK_audit_photo' })
  camera!: PinPhotoCamera;

  @Column({ type: 'integer' })
  deviceId!: number;

  @Column({ type: 'varchar' })
  state!: AuditPhotoState;

  @Column({ type: 'varchar', nullable: true })
  reason!: AuditPhotoReason | null;

  @Column({ type: 'varchar', nullable: true })
  filename!: string | null;

  @Column({ type: 'integer', nullable: true })
  size!: number | null;

  /** Allows one upload of this photo until `uploadUntil`. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  uploadTokenHash!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  uploadUntil!: Date | null;

  @Column({ type: 'timestamptz' })
  recordedAt!: Date;
}
