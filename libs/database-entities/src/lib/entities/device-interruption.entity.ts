import { Column, Entity, PrimaryColumn } from 'typeorm';

export type DeviceInterruptionMode = 'restore' | 'off' | 'none';

export interface DeviceLastRestore {
  /** ISO 8601. */
  at: string;
  results: { part: string; action: string; outcome: string }[];
}

/** What Attraccess does with one device after an interruption, and what it did last. No row: the default, never done. */
@Entity({ name: 'device_interruption' })
export class DeviceInterruption {
  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_interruption' })
  provider!: string;

  @PrimaryColumn({ type: 'text', primaryKeyConstraintName: 'PK_device_interruption' })
  deviceId!: string;

  @Column({ type: 'text', default: 'restore' })
  mode!: DeviceInterruptionMode;

  @Column({ type: 'jsonb', nullable: true })
  lastRestore!: DeviceLastRestore | null;
}
