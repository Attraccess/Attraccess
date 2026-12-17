import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { CustomDeviceDefinition, CustomDeviceKind } from '@attraccess/application-models';

/** An HTTP or MQTT device an administrator defined. Only its definition is stored, never a value. */
@Entity({ name: 'custom_device' })
export class CustomDevice {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_custom_device' })
  id!: string;

  /** `http` or `mqtt`; decides what the definition may contain and which provider offers the device. */
  @Column({ type: 'varchar', length: 10 })
  kind!: CustomDeviceKind;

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
