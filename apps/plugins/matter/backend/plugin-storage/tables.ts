// The Matter plugin's own tables, declared in the backend-neutral schema of the plugin storage contract.
//
// Baseline version 1 is the exact layout the three 1.x TypeORM migrations produced (physical table and column names,
// types, nullability, defaults, plain and unique indexes), so an installed database is adopted without running
// anything. Conventions of that layout, kept as they are:
//   - Timestamps are ISO-8601 strings in varchar columns, so they are `string` fields (not `timestamp`).
//   - JSON documents are JSON text in text columns (`text` fields); the code serializes them itself.
//   - An unbounded legacy `varchar` that can receive more than 255 characters is a `text` field (the 1.x SQLite database stored both
//     as TEXT, so adoption is unaffected); the bounded `string` default would refuse the write.
//   - Matter 64-bit IDs are decimal strings. There is no column that relates a Matter record to an Attraccess
//     resource or user table; user IDs are plain integers.
//   - History is kept: nothing is deleted by cascade, so there are no foreign keys between the tables.
// Later versions are listed in `MATTER_STORAGE.migrations`; `MATTER_TABLES` is the head shape after the last one.
// What the neutral schema cannot express (and the code therefore enforces in its transactions) is listed in
// `LEGACY_ONLY_CONSTRAINTS` at the end.
import {
  definePluginStorage,
  f,
  step,
  table,
  type PluginStorageField,
  type PluginStorageIndex,
  type PluginStorageTable,
} from '@attraccess/plugins-backend-sdk';
import { profileCatalogueData } from './v5-data';

/** Physical-name shorthand: the existing `plugin_matter_*` table. */
const physical = (name: string) => `plugin_matter_${name}`;

/** The ISO-8601 timestamp (varchar) of a legacy column. */
const iso = (column: string) => f.string({ column });

const connection = table(
  {
    id: f.integer(),
    // Validation allows URLs up to 2048 characters (connection/validation.ts); the legacy column is unbounded.
    url: f.text(),
    encryptedCredential: f.text({ column: 'encrypted_credential' }),
    caCertificate: f.text({ column: 'ca_certificate' }).optional(),
    credentialUpdatedAt: iso('credential_updated_at'),
    updatedAt: iso('updated_at'),
    updatedBy: f.integer({ column: 'updated_by' }).optional(),
  },
  { primaryKey: ['id'], physicalName: physical('connection') },
);

const fabrics = table(
  {
    id: f.string(),
    fabricId: f.string({ column: 'fabric_id' }),
    label: f.string().optional(),
    firstSeenAt: iso('first_seen_at'),
    lastSeenAt: iso('last_seen_at'),
    status: f.string(),
    retiredAt: iso('retired_at').optional(),
    fabricGeneration: f.integer({ column: 'fabric_generation' }).optional(),
    storageInstanceId: f.string({ column: 'storage_instance_id' }).optional(),
    rootCertFingerprint: f.string({ column: 'root_cert_fingerprint' }).optional(),
    recordedAt: iso('recorded_at').optional(),
  },
  { primaryKey: ['id'], physicalName: physical('fabrics') },
);

const nodes = table(
  {
    id: f.string(),
    fabricRef: f.string({ column: 'fabric_ref' }),
    nodeId: f.string({ column: 'node_id' }),
    vendorId: f.integer({ column: 'vendor_id' }).optional(),
    productId: f.integer({ column: 'product_id' }).optional(),
    vendorName: f.string({ column: 'vendor_name' }).optional(),
    productName: f.string({ column: 'product_name' }).optional(),
    serialNumber: f.string({ column: 'serial_number' }).optional(),
    uniqueId: f.string({ column: 'unique_id' }).optional(),
    hardwareVersion: f.integer({ column: 'hardware_version' }).optional(),
    softwareVersion: f.integer({ column: 'software_version' }).optional(),
    softwareVersionString: f.string({ column: 'software_version_string' }).optional(),
    attestationStatus: f.string({ column: 'attestation_status' }).optional(),
    attestationCheckedAt: iso('attestation_checked_at').optional(),
    displayName: f.string({ length: 100, column: 'display_name' }).optional(),
    description: f.string({ length: 500 }).optional(),
    location: f.string({ length: 100 }).optional(),
    lifecycleState: f.string({ column: 'lifecycle_state' }),
    detachedReason: f.string({ column: 'detached_reason' }).optional(),
    reachable: f.boolean().optional(),
    firstSeenAt: iso('first_seen_at'),
    lastSeenAt: iso('last_seen_at'),
    claimedAt: iso('claimed_at').optional(),
    claimedBy: f.integer({ column: 'claimed_by' }).optional(),
    detachedAt: iso('detached_at').optional(),
    archivedAt: iso('archived_at').optional(),
    archivedBy: f.integer({ column: 'archived_by' }).optional(),
    removedAt: iso('removed_at').optional(),
    removedBy: f.integer({ column: 'removed_by' }).optional(),
    removalReason: f.string({ column: 'removal_reason' }).optional(),
    mergedInto: f.string({ column: 'merged_into' }).optional(),
    createdAt: iso('created_at'),
    updatedAt: iso('updated_at'),
  },
  {
    primaryKey: ['id'],
    indexes: [{ name: 'IDX_plugin_matter_nodes_lifecycle', fields: ['lifecycleState'] }],
    physicalName: physical('nodes'),
  },
);

const endpoints = table(
  {
    id: f.string(),
    nodeRef: f.string({ column: 'node_ref' }),
    endpointId: f.integer({ column: 'endpoint_id' }),
    parentEndpointId: f.integer({ column: 'parent_endpoint_id' }).optional(),
    deviceTypes: f.text({ column: 'device_types' }),
    profile: f.string(),
    displayName: f.string({ length: 100, column: 'display_name' }).optional(),
    description: f.string({ length: 500 }).optional(),
    location: f.string({ length: 100 }).optional(),
    bridged: f.boolean().optional(),
    bridgedUniqueId: f.string({ column: 'bridged_unique_id' }).optional(),
    bridgedNodeLabel: f.string({ column: 'bridged_node_label' }).optional(),
    bridgedVendorName: f.string({ column: 'bridged_vendor_name' }).optional(),
    bridgedProductName: f.string({ column: 'bridged_product_name' }).optional(),
    bridgedSerialNumber: f.string({ column: 'bridged_serial_number' }).optional(),
    bridgedReachable: f.boolean({ column: 'bridged_reachable' }).optional(),
    firstSeenAt: iso('first_seen_at'),
    lastSeenAt: iso('last_seen_at'),
    removedAt: iso('removed_at').optional(),
    removalReason: f.string({ column: 'removal_reason' }).optional(),
  },
  { primaryKey: ['id'], physicalName: physical('endpoints') },
);

const endpointClusters = table(
  {
    id: f.string(),
    endpointRef: f.string({ column: 'endpoint_ref' }),
    clusterId: f.integer({ column: 'cluster_id' }),
    role: f.string(),
    revision: f.integer().optional(),
    featureMap: f.integer({ column: 'feature_map' }).optional(),
    attributeIds: f.text({ column: 'attribute_ids' }),
    acceptedCommandIds: f.text({ column: 'accepted_command_ids' }),
    removedAt: iso('removed_at').optional(),
  },
  { primaryKey: ['id'], physicalName: physical('endpoint_clusters') },
);

const endpointCapabilities = table(
  {
    id: f.string(),
    endpointRef: f.string({ column: 'endpoint_ref' }),
    capability: f.string(),
    sourceClusterId: f.integer({ column: 'source_cluster_id' }),
    details: f.text(),
  },
  {
    primaryKey: ['id'],
    indexes: [{ name: 'UQ_plugin_matter_endpoint_capabilities', fields: ['endpointRef', 'capability'], unique: true }],
    physicalName: physical('endpoint_capabilities'),
  },
);

const endpointState = table(
  {
    id: f.string(),
    endpointRef: f.string({ column: 'endpoint_ref' }),
    stateKey: f.string({ column: 'state_key' }),
    reportedValue: f.text({ column: 'reported_value' }).optional(),
    reportedAt: iso('reported_at').optional(),
    receivedAt: iso('received_at').optional(),
    source: f.string().optional(),
    quality: f.string().optional(),
    staleAfterMs: f.integer({ column: 'stale_after_ms' }).withDefault(600_000),
    requestedValue: f.text({ column: 'requested_value' }).optional(),
    requestedAt: iso('requested_at').optional(),
    requestedBy: f.integer({ column: 'requested_by' }).optional(),
    requestId: f.string({ column: 'request_id' }).optional(),
    correlationId: f.string({ column: 'correlation_id' }).optional(),
    commandState: f.string({ column: 'command_state' }).withDefault('none'),
    acceptedAt: iso('accepted_at').optional(),
    commandReportedAt: iso('command_reported_at').optional(),
    externalChangeAt: iso('external_change_at').optional(),
    externalChangeValue: f.text({ column: 'external_change_value' }).optional(),
    faultCode: f.string({ column: 'fault_code' }).optional(),
    // The sidecar reports fault messages of up to 256 characters (matter-contract `device.state`).
    faultMessage: f.text({ column: 'fault_message' }).optional(),
    faultAt: iso('fault_at').optional(),
    updatedAt: iso('updated_at'),
  },
  {
    primaryKey: ['id'],
    indexes: [{ name: 'UQ_plugin_matter_endpoint_state_key', fields: ['endpointRef', 'stateKey'], unique: true }],
    physicalName: physical('endpoint_state'),
  },
);

const commands = table(
  {
    requestId: f.string({ column: 'request_id' }),
    endpointRef: f.string({ column: 'endpoint_ref' }),
    clusterId: f.integer({ column: 'cluster_id' }),
    commandId: f.integer({ column: 'command_id' }),
    stateKey: f.string({ column: 'state_key' }).optional(),
    requestedAt: iso('requested_at'),
    requestedBy: f.integer({ column: 'requested_by' }).optional(),
    correlationId: f.string({ column: 'correlation_id' }).optional(),
    outcome: f.string(),
    acceptedAt: iso('accepted_at').optional(),
    reportedAt: iso('reported_at').optional(),
    failureCode: f.string({ column: 'failure_code' }).optional(),
  },
  {
    primaryKey: ['requestId'],
    indexes: [{ name: 'IDX_plugin_matter_commands_requested_at', fields: ['requestedAt', 'requestId'] }],
    physicalName: physical('commands'),
  },
);

const reconciliationStatus = table(
  {
    id: f.integer(),
    lastStartedAt: iso('last_started_at').optional(),
    lastFinishedAt: iso('last_finished_at').optional(),
    lastResult: f.string({ column: 'last_result' }).optional(),
    lastSummary: f.text({ column: 'last_summary' }).optional(),
    sidecarFabricId: f.string({ column: 'sidecar_fabric_id' }).optional(),
  },
  { primaryKey: ['id'], physicalName: physical('reconciliation_status') },
);

const recoveryKeys = table(
  {
    id: f.string(),
    keyId: f.string({ column: 'key_id' }),
    encryptedKey: f.text({ column: 'encrypted_key' }),
    createdAt: iso('created_at'),
    acknowledgedAt: iso('acknowledged_at').optional(),
    retiredAt: iso('retired_at').optional(),
  },
  {
    primaryKey: ['id'],
    indexes: [{ name: 'UQ_plugin_matter_recovery_keys_key_id', fields: ['keyId'], unique: true }],
    physicalName: physical('recovery_keys'),
  },
);

const backups = table(
  {
    id: f.string(),
    createdAt: iso('created_at'),
    trigger: f.string(),
    actor: f.integer().optional(),
    outcome: f.string(),
    reason: f.string().optional(),
    sizeBytes: f.integer({ column: 'size_bytes' }).optional(),
    sha256: f.string().optional(),
    formatVersion: f.integer({ column: 'format_version' }).optional(),
    pluginVersion: f.string({ column: 'plugin_version' }).optional(),
    sidecarVersion: f.string({ column: 'sidecar_version' }).optional(),
    matterJsVersion: f.string({ column: 'matter_js_version' }).optional(),
    storageSchemaVersion: f.integer({ column: 'storage_schema_version' }).optional(),
    pluginMigration: f.string({ column: 'plugin_migration' }).optional(),
    fabricId: f.string({ column: 'fabric_id' }).optional(),
    rootCertFingerprint: f.string({ column: 'root_cert_fingerprint' }).optional(),
    fabricGeneration: f.integer({ column: 'fabric_generation' }).optional(),
    storageInstanceId: f.string({ column: 'storage_instance_id' }).optional(),
    recoveryKeyId: f.string({ column: 'recovery_key_id' }).optional(),
    consistent: f.boolean().optional(),
    // The encrypted backup file, base64 in text: the neutral schema has no binary type, and the legacy column is a
    // `blob`. Rows written by 1.x hold raw bytes there; `plugin-storage/blob.ts` reads both.
    blob: f.text().optional(),
  },
  {
    primaryKey: ['id'],
    indexes: [{ name: 'IDX_plugin_matter_backups_created_at', fields: ['createdAt'] }],
    physicalName: physical('backups'),
  },
);

/** The tables as baseline version 1 creates them: exactly the 1.x layout. */
export const MATTER_BASELINE_TABLES = {
  connection,
  fabrics,
  nodes,
  endpoints,
  endpointClusters,
  endpointCapabilities,
  endpointState,
  commands,
  reconciliationStatus,
  recoveryKeys,
  backups,
};

/**
 * Version 2: plain lookup indexes on the identity columns that telemetry and reconciliation query by. In the 1.x layout
 * only the partial unique indexes (`LEGACY_ONLY_CONSTRAINTS`) covered these columns, so new installations scanned the
 * tables. Installed databases keep the partial indexes and get these as well; the names are generated.
 */
export const LOOKUP_INDEXES = {
  fabrics: [{ fields: ['fabricId'] }],
  nodes: [{ fields: ['fabricRef', 'nodeId'] }],
  endpoints: [{ fields: ['nodeRef', 'endpointId'] }],
  endpointClusters: [{ fields: ['endpointRef', 'clusterId', 'role'] }],
} as const satisfies Partial<Record<keyof typeof MATTER_BASELINE_TABLES, readonly PluginStorageIndex[]>>;

/**
 * Version 3 (ATT-1002): the device's other administrators (JSON text) and whether the node was commissioned with an
 * attestation override. Both nullable: rows written before carry null.
 */
export const NODE_V3_FIELDS = {
  administrators: f.text().optional(),
  attestationOverridden: f.boolean({ column: 'attestation_overridden' }).optional(),
};

/**
 * Version 4 (ATT-1004): where the event stream stands, the health of each node, and the ledger that makes event,
 * outcome and health handling idempotent.
 */
// New tables take the derived `plugin_<namespace>_<table>` name: only the 1.x tables adopt an explicit one.
export const STREAM_POSITION_TABLE = table(
  {
    // Singleton row 1.
    id: f.integer(),
    /** The last event cursor the plugin applied; the next connection resumes from it. */
    cursor: f.string().optional(),
    updatedAt: iso('updated_at'),
  },
  { primaryKey: ['id'] },
);

export const NODE_HEALTH_TABLE = table(
  {
    nodeRef: f.string({ column: 'node_ref' }),
    healthState: f.string({ column: 'health_state' }),
    /** The last state other than `unknown`: transitions are judged against it, so a sidecar outage hides none. */
    knownHealthState: f.string({ column: 'known_health_state' }).optional(),
    healthReason: f.string({ column: 'health_reason' }).optional(),
    healthSince: iso('health_since'),
    /** The last sign of life: a report, a keep-alive or a check-in. */
    lastContactAt: iso('last_contact_at').optional(),
    connectionState: f.string({ column: 'connection_state' }).optional(),
    subscriptionActive: f.boolean({ column: 'subscription_active' }).optional(),
    maxIntervalSec: f.integer({ column: 'max_interval_sec' }).optional(),
    intermittent: f.boolean().optional(),
    /** ICD facts as the sidecar reported them (JSON text). */
    icd: f.text().optional(),
    lastRecoveredAt: iso('last_recovered_at').optional(),
    /** A device fault (lock alarm, jammed motor) that keeps the node faulted until it clears. */
    faultCode: f.string({ column: 'fault_code' }).optional(),
    faultAt: iso('fault_at').optional(),
    // The per-node event watermark and recovery cursor of the dedup ledger live here too: resetting a health row
    // forgets which events were applied.
    /** Highest Matter event number applied (decimal string): the per-node low-water mark of the ledger. */
    lastEventNumber: f.string({ column: 'last_event_number' }).optional(),
    /** Set while events may have been missed: the first event number a recovery read must fetch. */
    recoverFrom: f.string({ column: 'recover_from' }).optional(),
    /** When observation broke (subscription lost, sidecar gone); events before the recovery happened unobserved. */
    unobservedSince: iso('unobserved_since').optional(),
    /** Last number of fabrics the device listed (OperationalCredentials CommissionedFabrics). */
    commissionedFabrics: f.integer({ column: 'commissioned_fabrics' }).optional(),
    /** Rate limit of operational health audit entries. */
    lastHealthAuditAt: iso('last_health_audit_at').optional(),
    updatedAt: iso('updated_at'),
  },
  { primaryKey: ['nodeRef'] },
);

export const DEDUP_KEYS_TABLE = table(
  {
    /** `event:<fabricId>:<nodeId>:<eventNumber>`, `outcome:<requestId>:<outcome>`, `health:<nodeRef>:<transition>:<window>`, `gap:<nodeRef>:<from>:<to>`. */
    key: f.string(),
    kind: f.string(),
    nodeRef: f.string({ column: 'node_ref' }).optional(),
    createdAt: iso('created_at'),
  },
  {
    primaryKey: ['key'],
    indexes: [{ fields: ['createdAt'] }],
  },
);

export const V4_TABLES = {
  streamPosition: STREAM_POSITION_TABLE,
  nodeHealth: NODE_HEALTH_TABLE,
  dedupKeys: DEDUP_KEYS_TABLE,
};

/** Version 4 columns of existing tables. */
export const ENDPOINT_STATE_V4_FIELDS = {
  /** The value changed while nothing observed the device; a reconciliation found it. Not a transition anyone saw. */
  changedWhileUnobservedAt: iso('changed_while_unobserved_at').optional(),
};
export const RECONCILIATION_V4_FIELDS = {
  /** What started the last run: connect, sidecar_restart, missed_sequence, subscription_reestablished, ... */
  lastTrigger: f.string({ column: 'last_trigger' }).optional(),
};

/**
 * Version 5 (ATT-1009): the last reset or wrap of a cumulative energy counter (JSON text: kind, previous value in kWh,
 * when). The state row keeps only the last value, so the event is recorded when the report that shows it arrives.
 */
export const ENDPOINT_STATE_V5_FIELDS = {
  counterEvent: f.text({ column: 'counter_event' }).optional(),
};

/**
 * Version 6 (ATT-1011): what a command asked for and how it went, each phase on its own. `outcome` keeps the state
 * vocabulary (requested, accepted, reported, uncertain, failed); `result` is the final code. All nullable: rows
 * written before carry null.
 */
export const COMMAND_V6_FIELDS = {
  profileKey: f.string({ column: 'profile_key' }).optional(),
  profileCommandId: f.string({ column: 'profile_command_id' }).optional(),
  /** The typed arguments (JSON text), only the declared ones. */
  args: f.text().optional(),
  origin: f.string().optional(),
  confirmed: f.boolean().optional(),
  requestedValue: f.text({ column: 'requested_value' }).optional(),
  reportedValue: f.text({ column: 'reported_value' }).optional(),
  rejectedAt: iso('rejected_at').optional(),
  timedOutAt: iso('timed_out_at').optional(),
  uncertainActuation: f.boolean({ column: 'uncertain_actuation' }).optional(),
  result: f.string().optional(),
  reason: f.string().optional(),
  lateReportAt: iso('late_report_at').optional(),
  lateReportValue: f.text({ column: 'late_report_value' }).optional(),
};

const withFields = <T extends PluginStorageTable, F extends Record<string, PluginStorageField>>(
  definition: T,
  fields: F,
): PluginStorageTable<T['fields'] & F> =>
  ({ ...definition, fields: { ...definition.fields, ...fields } }) as unknown as PluginStorageTable<T['fields'] & F>;

const withIndexes = <T extends PluginStorageTable>(definition: T, indexes: readonly PluginStorageIndex[]): T => ({
  ...definition,
  indexes: [...definition.indexes, ...indexes],
});

/** Head shape of the Matter tables: the baseline plus the indexes of version 2 and the additions of 3 to 6. */
export const MATTER_TABLES = {
  ...MATTER_BASELINE_TABLES,
  ...V4_TABLES,
  endpointState: withFields(withFields(endpointState, ENDPOINT_STATE_V4_FIELDS), ENDPOINT_STATE_V5_FIELDS),
  reconciliationStatus: withFields(reconciliationStatus, RECONCILIATION_V4_FIELDS),
  commands: withFields(commands, COMMAND_V6_FIELDS),
  fabrics: withIndexes(fabrics, LOOKUP_INDEXES.fabrics),
  nodes: withIndexes(withFields(nodes, NODE_V3_FIELDS), LOOKUP_INDEXES.nodes),
  endpoints: withIndexes(endpoints, LOOKUP_INDEXES.endpoints),
  endpointClusters: withIndexes(endpointClusters, LOOKUP_INDEXES.endpointClusters),
};

/** Class names of every TypeORM migration the 1.x plugin shipped, in order. */
export const LEGACY_MIGRATIONS = [
  'CreateMatterConnection1793900000000',
  'CreateMatterDeviceModel1793900001000',
  'CreateMatterBackup1793900002000',
] as const;

/**
 * Constraints of the 1.x layout the neutral schema cannot express. Installed databases keep them (the tables are
 * adopted as they are); new installations do not get them, so the plugin enforces each one in code, inside the
 * transaction that writes. Listed so the baseline test can tell a deliberate gap from an accidental one.
 */
export const LEGACY_ONLY_CONSTRAINTS = {
  partialUniqueIndexes: [
    'UQ_plugin_matter_fabrics_live',
    'UQ_plugin_matter_nodes_live_identity',
    'UQ_plugin_matter_endpoints_live',
    'UQ_plugin_matter_endpoint_clusters_live',
    'UQ_plugin_matter_recovery_keys_current',
  ],
  checkConstraints: [
    'CHK_plugin_matter_connection_singleton',
    'CHK_plugin_matter_fabrics_status',
    'CHK_plugin_matter_nodes_lifecycle',
    'CHK_plugin_matter_nodes_detached_reason',
    // Allows only force_removed|merged|replaced. It never reaches a 2.0 install: the 1.x Matter migrations shipped
    // only in the 1.11 betas on SQLite, and the PostgreSQL import does not copy plugin tables, so the 2.0 reasons
    // removed_from_fabric and forced_from_fabric are never refused in practice.
    'CHK_plugin_matter_nodes_removal_reason',
    'CHK_plugin_matter_nodes_attestation',
    'CHK_plugin_matter_endpoints_range',
    'CHK_plugin_matter_endpoints_removal_reason',
    'CHK_plugin_matter_endpoint_clusters_role',
    'CHK_plugin_matter_endpoint_state_command',
    'CHK_plugin_matter_endpoint_state_quality',
    'CHK_plugin_matter_endpoint_state_source',
    'CHK_plugin_matter_commands_outcome',
    'CHK_plugin_matter_reconciliation_status_singleton',
    'CHK_plugin_matter_reconciliation_status_result',
    'CHK_plugin_matter_backups_outcome',
    'CHK_plugin_matter_backups_trigger',
  ],
  columnTypeDeviations: { plugin_matter_backups: { blob: 'blob stored as text (base64)' } },
} as const;

export const MATTER_STORAGE = definePluginStorage({
  tables: MATTER_TABLES,
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: Object.entries(MATTER_BASELINE_TABLES).map(([name, definition]) => step.createTable(name, definition)),
    },
    {
      version: 2,
      name: 'lookup-indexes',
      steps: Object.entries(LOOKUP_INDEXES).flatMap(([name, indexes]) =>
        indexes.map((index) => step.addIndex(name, index)),
      ),
    },
    {
      version: 3,
      name: 'node-administrators',
      steps: Object.entries(NODE_V3_FIELDS).map(([field, definition]) => step.addColumn('nodes', field, definition)),
    },
    {
      version: 4,
      name: 'subscription-health',
      steps: [
        ...Object.entries(V4_TABLES).map(([name, definition]) => step.createTable(name, definition)),
        ...Object.entries(ENDPOINT_STATE_V4_FIELDS).map(([field, definition]) =>
          step.addColumn('endpointState', field, definition),
        ),
        ...Object.entries(RECONCILIATION_V4_FIELDS).map(([field, definition]) =>
          step.addColumn('reconciliationStatus', field, definition),
        ),
      ],
    },
    {
      version: 5,
      name: 'energy-counter-events',
      steps: Object.entries(ENDPOINT_STATE_V5_FIELDS).map(([field, definition]) =>
        step.addColumn('endpointState', field, definition),
      ),
      data: profileCatalogueData,
    },
    {
      version: 6,
      name: 'command-execution',
      steps: Object.entries(COMMAND_V6_FIELDS).map(([field, definition]) =>
        step.addColumn('commands', field, definition),
      ),
    },
  ],
  adoption: { legacyMigrations: LEGACY_MIGRATIONS, namespace: 'matter' },
});
