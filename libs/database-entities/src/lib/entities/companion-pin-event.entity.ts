import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A PIN event of a PC or iPad that has its audit entry. The app sends an event again until it hears that it arrived;
 * this row is how the server knows it already. No relation to the device: a deleted one leaves its events behind.
 */
@Entity()
@Index('IDX_companion_pin_event_device', ['deviceId', 'recordedAt'])
@Index('IDX_companion_pin_event_recorded', ['recordedAt'])
export class CompanionPinEvent {
  /** Also the `operationId` of the audit entry. */
  @PrimaryColumn({ type: 'varchar', primaryKeyConstraintName: 'PK_companion_pin_event' })
  operationId!: string;

  @Column({ type: 'integer' })
  deviceId!: number;

  @Column({ type: 'timestamptz' })
  recordedAt!: Date;
}
