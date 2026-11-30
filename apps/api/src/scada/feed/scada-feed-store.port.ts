import type { ScadaFeedRecord, ScadaFeedSettings, ScadaFeedStatusRecord } from '@attraccess/application-models';

export interface ScadaFeedStore {
  find(mqttServerId: number): Promise<ScadaFeedRecord | null>;
  listEnabled(): Promise<ScadaFeedRecord[]>;
  /**
   * Creates or replaces the settings and raises the revision; a change of `personalData` or `enabled` also raises
   * `personalDataRevision`. `newSecret` is stored only for a new feed.
   */
  saveSettings(mqttServerId: number, settings: ScadaFeedSettings, newSecret: string): Promise<ScadaFeedRecord>;
  /** Stores a new (encrypted) pseudonym secret and raises the revision. */
  setPseudonymSecret(mqttServerId: number, secret: string): Promise<void>;
  /** The bdSeq of a new connection: the previous one plus one, 0 after 255. Atomic across instances. */
  nextBdSeq(mqttServerId: number): Promise<number>;
  writeStatus(mqttServerId: number, status: ScadaFeedStatusRecord): Promise<void>;
}

export const SCADA_FEED_STORE = Symbol.for('attraccess.scada.feed-store');
