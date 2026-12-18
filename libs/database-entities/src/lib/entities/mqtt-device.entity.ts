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

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
