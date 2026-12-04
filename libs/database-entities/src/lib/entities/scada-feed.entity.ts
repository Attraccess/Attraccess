import type { ScadaCategories, ScadaFeedStatusRecord } from '@attraccess/application-models';
import { ScadaPersonalData } from '@attraccess/application-models';
import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { MqttServer } from './mqttServer.entity';

/** The Sparkplug B feed of one MQTT server; deleted with the server. */
@Entity('scada_feed')
export class ScadaFeed {
  @PrimaryColumn({ type: 'integer' })
  mqttServerId!: number;

  @OneToOne(() => MqttServer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'mqttServerId' })
  mqttServer?: MqttServer;

  @Column({ type: 'boolean', default: false })
  enabled!: boolean;

  @Column({ type: 'text' })
  groupId!: string;

  @Column({ type: 'text' })
  edgeNodeId!: string;

  @Column({ type: 'text', nullable: true })
  primaryHostId!: string | null;

  @Column({ type: 'jsonb' })
  categories!: ScadaCategories;

  @Column({ type: 'jsonb', default: {} })
  pluginCategories!: Record<string, boolean>;

  @Column({ type: 'varchar', default: ScadaPersonalData.OFF })
  personalData!: ScadaPersonalData;

  @Column({ type: 'integer', default: 0 })
  personalDataRevision!: number;

  /** After each birth, the current values go out once more as NDATA/DDATA (for hosts that ignore birth values). */
  @Column({ type: 'boolean', default: true })
  publishValuesAfterBirth!: boolean;

  /** Encrypted with the EncryptionService. */
  @Column({ type: 'text' })
  pseudonymSecret!: string;

  @Column({ type: 'integer', default: -1 })
  bdSeq!: number;

  @Column({ type: 'integer', default: 0 })
  revision!: number;

  @Column({ type: 'jsonb', nullable: true })
  status!: ScadaFeedStatusRecord | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
