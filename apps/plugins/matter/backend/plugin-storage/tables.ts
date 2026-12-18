// The Matter plugin's own tables, declared in the backend-neutral schema of the plugin storage contract.
//
// There are four kinds: the sidecar connection, the matter.js storage of the sidecar (the single store of every Matter
// fact, encrypted), the bookkeeping that writes each history entry exactly once, and the battery notification state
// (which notices were sent, so a restart sends none again). Nothing relates a Matter record to an Attraccess resource.
import { definePluginStorage, f, step, table } from '@attraccess/plugins-backend-sdk';
import { LEGACY_MIGRATIONS, MATTER_BASELINE_TABLES, MATTER_HISTORY, STREAM_POSITION_TABLE } from './history';

/**
 * The sidecar's matter.js storage: one row per key, under its context path (`<namespace>.<context>...`). Values are
 * encrypted with the host's secrets, so a database dump is only usable with the host secret key.
 */
export const MATTER_STORAGE_TABLE = table(
  {
    context: f.string({ length: 512 }),
    key: f.string({ length: 128 }),
    value: f.text(),
  },
  { primaryKey: ['context', 'key'] },
);

/** What the history of one node needs: where its events stand and what still has to be read. No device facts. */
export const NODE_HISTORY_TABLE = table(
  {
    /** `<fabricId>:<nodeId>`. */
    node: f.string({ length: 64 }),
    /** Highest Matter event number applied (decimal string): the per-node low-water mark of the dedup ledger. */
    lastEventNumber: f.string().optional(),
    /** Set while events may have been missed: the first event number a recovery read must fetch. */
    recoverFrom: f.string().optional(),
    /** When observation broke; events before the recovery happened unobserved. */
    unobservedSince: f.string().optional(),
    /** The last health state other than `unknown`: transitions are judged against it, so an outage hides none. */
    knownHealthState: f.string().optional(),
    /** Last number of fabrics the device listed: only a change is history. */
    commissionedFabrics: f.integer().optional(),
    updatedAt: f.string(),
  },
  { primaryKey: ['node'] },
);

/** The ledger that makes event, outcome, health and gap entries idempotent. */
export const HISTORY_KEYS_TABLE = table(
  {
    key: f.string({ length: 200 }),
    createdAt: f.string(),
  },
  { primaryKey: ['key'], indexes: [{ fields: ['createdAt'] }] },
);

/** Per battery endpoint: which notices were sent (re-armed per D5), and when a replacement was last detected (D6). */
export const BATTERY_NOTICES_TABLE = table(
  {
    /** `<fabricId>:<nodeId>:<endpointId>`. */
    endpoint: f.string({ length: 96 }),
    warningSent: f.boolean(),
    criticalSent: f.boolean(),
    replacementSent: f.boolean(),
    faultSent: f.boolean(),
    /** The last percent seen (0–100), to notice a jump of a replacement or recharge. */
    lastPercent: f.integer().optional(),
    /** When Attraccess last detected a replacement or recharge. */
    replacedAt: f.string().optional(),
    updatedAt: f.string(),
  },
  { primaryKey: ['endpoint'] },
);

/** The one row of battery notification levels (percent). */
export const BATTERY_SETTINGS_TABLE = table(
  {
    id: f.integer(),
    warningPercent: f.integer(),
    criticalPercent: f.integer(),
    updatedAt: f.string(),
  },
  { primaryKey: ['id'] },
);

/** Read by the host's adoption suite next to `MATTER_STORAGE`. */
export { LEGACY_ONLY_CONSTRAINTS } from './history';

export const MATTER_TABLES = {
  connection: MATTER_BASELINE_TABLES.connection,
  streamPosition: STREAM_POSITION_TABLE,
  matterStorage: MATTER_STORAGE_TABLE,
  nodeHistory: NODE_HISTORY_TABLE,
  historyKeys: HISTORY_KEYS_TABLE,
  batteryNotices: BATTERY_NOTICES_TABLE,
  batterySettings: BATTERY_SETTINGS_TABLE,
};

/** Tables version 7 drops: the former copy of the fabric and its devices, backups and recovery keys. */
export const DROPPED_TABLES = [
  'fabrics',
  'nodes',
  'endpoints',
  'endpointClusters',
  'endpointCapabilities',
  'endpointState',
  'commands',
  'reconciliationStatus',
  'recoveryKeys',
  'backups',
  'nodeHealth',
  'dedupKeys',
] as const;

export const MATTER_STORAGE = definePluginStorage({
  tables: MATTER_TABLES,
  migrations: [
    ...MATTER_HISTORY,
    {
      version: 7,
      name: 'one-source-of-truth',
      steps: [
        ...DROPPED_TABLES.map((name) => step.dropTable(name)),
        step.createTable('matterStorage', MATTER_STORAGE_TABLE),
        step.createTable('nodeHistory', NODE_HISTORY_TABLE),
        step.createTable('historyKeys', HISTORY_KEYS_TABLE),
      ],
    },
    {
      version: 8,
      name: 'battery-notifications',
      steps: [
        step.createTable('batteryNotices', BATTERY_NOTICES_TABLE),
        step.createTable('batterySettings', BATTERY_SETTINGS_TABLE),
      ],
    },
  ],
  adoption: { legacyMigrations: LEGACY_MIGRATIONS, namespace: 'matter' },
  // The fabric (its keys and every commissioned node) lives in these tables: deleting them must never be casual.
  protection: {
    reason: {
      en:
        'These tables hold the Matter fabric. Deleting them destroys it: every Matter device must be factory reset ' +
        'and added again.',
      de:
        'Diese Tabellen enthalten die Matter-Fabric. Wenn Sie sie löschen, geht die Fabric verloren: Jedes Matter-Gerät muss ' +
        'auf Werkseinstellungen zurückgesetzt und neu hinzugefügt werden.',
    },
  },
});
