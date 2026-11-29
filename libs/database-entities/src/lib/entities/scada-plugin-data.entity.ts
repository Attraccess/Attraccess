import type { ScadaMetricValue, ScadaPluginFeedValues, ScadaPluginMetricRecord } from '@attraccess/application-models';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Resource } from './resource.entity';

/**
 * Metrics a plugin added to the SCADA feed through `context.scada`. Stored so every API instance, whichever one
 * publishes the feed, can put them into a birth without asking the plugin again.
 */
@Entity('scada_plugin_data')
export class ScadaPluginData {
  @PrimaryColumn({ type: 'varchar' })
  pluginName!: string;

  /** `resource:<id>` or `device:<key>`. */
  @PrimaryColumn({ type: 'varchar' })
  targetKey!: string;

  @Index('IDX_scada_plugin_data_resource')
  @Column({ type: 'integer', nullable: true })
  resourceId!: number | null;

  @ManyToOne(() => Resource, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'resourceId' })
  resource?: Resource | null;

  @Column({ type: 'varchar', nullable: true })
  deviceKey!: string | null;

  @Column({ type: 'jsonb' })
  metrics!: ScadaPluginMetricRecord[];

  @Column({ type: 'jsonb', default: {} })
  values!: Record<string, ScadaMetricValue>;

  /** The values of personal metrics, per MQTT server id of the feed they were written for. */
  @Column({ type: 'jsonb', default: {} })
  feedValues!: Record<string, ScadaPluginFeedValues>;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
