import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { MqttDeviceDefinition } from '@attraccess/application-models';

/** An MQTT device an administrator defined. Only its definition is stored, never a value. */
@Entity({ name: 'mqtt_device' })
export class MqttDevice {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_mqtt_device' })
  id!: string;

  @Column({ type: 'text' })
  name!: string;

  /** It has no secret values. */
  @Column({ type: 'jsonb' })
  definition!: MqttDeviceDefinition;

  /** The `provider:deviceId` somebody keeps this device alongside, so it is not offered to be replaced by it. */
  @Column({ type: 'text', nullable: true })
  keptBeside!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
