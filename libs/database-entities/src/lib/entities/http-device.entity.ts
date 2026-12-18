import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { HttpDeviceDefinition } from '@attraccess/application-models';

/** An HTTP device an administrator defined. Only its definition is stored, never a value. */
@Entity({ name: 'http_device' })
export class HttpDevice {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_http_device' })
  id!: string;

  @Column({ type: 'text' })
  name!: string;

  /** Secret values in it are encrypted. */
  @Column({ type: 'jsonb' })
  definition!: HttpDeviceDefinition;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
