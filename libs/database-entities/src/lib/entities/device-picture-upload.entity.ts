import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** The picture an administrator uploaded for one device. */
@Entity({ name: 'device_picture_upload' })
export class DevicePictureUpload {
  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_picture_upload' })
  provider!: string;

  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_picture_upload' })
  deviceId!: string;

  @Column({ type: 'text' })
  filename!: string;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
