import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { CustomDeviceDefinition } from '@attraccess/application-models';

/** A device an administrator defined over HTTP or MQTT. Only its definition is stored, never a value. */
@Entity({ name: 'custom_device' })
export class CustomDevice {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_custom_device' })
  id!: string;

  @Column({ type: 'text' })
  name!: string;

  /** Secret values in it are encrypted. */
  @Column({ type: 'jsonb' })
  definition!: CustomDeviceDefinition;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
