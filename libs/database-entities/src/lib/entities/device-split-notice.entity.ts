import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A device that was defined for HTTP and MQTT at once and was split in two when devices became HTTP or MQTT only.
 * Stays until an administrator dismisses the notice.
 */
@Entity({ name: 'device_split_notice' })
export class DeviceSplitNotice {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_device_split_notice' })
  id!: number;

  /** The name the device had before the split. */
  @Column({ type: 'text' })
  name!: string;

  /** Null when the device had no HTTP part. */
  @Column({ type: 'uuid', nullable: true })
  httpDeviceId!: string | null;

  /** The first MQTT half. Null when the device had no MQTT part. */
  @Column({ type: 'uuid', nullable: true })
  mqttDeviceId!: string | null;

  /** More MQTT halves: an MQTT device uses one server, so one that used several is split by server. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  otherMqttDeviceIds!: string[];

  /** Flow nodes that used a part both halves have, or none; they stay with the half that kept the old ID. Null: none. */
  @Column({ type: 'integer', nullable: true })
  unresolvedNodes!: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
