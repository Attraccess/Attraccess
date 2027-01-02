import { f, table } from '@attraccess/plugins-backend-sdk';

/**
 * Head shape of the WAGO plugin tables. Baseline version 1 of the storage definition creates exactly this layout,
 * which is what the nineteen 1.x TypeORM migrations produced; installed databases are adopted without running DDL.
 *
 * Conventions kept from the 1.x layout (adoption must not change a column):
 * - Field names are the entity property names, `column` is the existing snake_case column.
 * - Timestamps are ISO-8601 strings in `varchar` columns, compared lexicographically (so `f.string`, not `f.timestamp`).
 * - Snapshots, provenance and metadata are JSON documents in `text` columns, serialized by the plugin (so `f.text`).
 * - Text that can exceed 255 characters (free-form text, values reported by a controller or set by an administrator
 *   without a length check) is declared `f.text`; the legacy `varchar` columns are unbounded and the 1.x SQLite database gave both
 *   the same TEXT affinity, so adoption is unaffected.
 * - Core identifiers (MQTT server ids, user ids) are plain integers. Only plugin tables are referenced.
 * - Controller sequences are `decimal(15, 0)` strings: a runtime announces `Date.now()`, beyond PostgreSQL's 32-bit
 *   `integer` that baseline version 1 declared (storage version 3 replaces the column).
 * - Lease deadlines are `f.timestamp` (null when no lease is held). Baseline version 1 declared them as epoch
 *   milliseconds in `f.integer` columns, which PostgreSQL creates as 32-bit `integer`, too small for a deadline;
 *   version 2 replaces those columns (see `wagoBaselineTables` and the storage definition).
 */
/**
 * A CC100 order number such as `751-9403`, null until it is read from the controller. Storage version 4 adds the
 * column with the default `751-9301`, which fills every row from before variants were detected.
 */
function wagoControllerModelField() {
  return f.string({ column: 'controller_model' }).optional().withDefault('751-9301');
}

export const wagoTables = {
  controllers: table(
    {
      id: f.id(),
      /** Reported by the controller without a length limit. */
      hardwareId: f.text({ column: 'hardware_id' }),
      trustState: f.string({ column: 'trust_state' }),
      name: f.text().optional(),
      mqttServerId: f.integer({ column: 'mqtt_server_id' }).optional(),
      /** Durable permanent-identity provisioning intent, retained until confirmed revocation. */
      credentialMqttServerId: f.integer({ column: 'credential_mqtt_server_id' }).optional(),
      /** Changes whenever permanent broker credentials are issued, so that an old claim is never mistaken for it. */
      credentialEpoch: f.string({ column: 'credential_epoch' }).optional(),
      enrollmentId: f.integer({ column: 'enrollment_id' }).optional(),
      pairingCodeHash: f.string({ column: 'pairing_code_hash' }),
      /** Fingerprint, protocol and runtime version come from the controller's announcement, without a length limit. */
      fingerprint: f.text().optional(),
      protocolVersion: f.text({ column: 'protocol_version' }),
      runtimeVersion: f.text({ column: 'runtime_version' }),
      /** JSON array of capability names. */
      capabilities: f.text(),
      /** Discovery announces epoch milliseconds (see storage version 3); larger values are refused (`MAX_STORED_SEQUENCE`). */
      lastSequence: f.decimal(15, 0, { column: 'last_sequence' }).withDefault('0'),
      lastHeartbeatAt: f.string({ column: 'last_heartbeat_at' }).optional(),
      lastSeenAt: f.string({ column: 'last_seen_at' }),
      compatibilityError: f.text({ column: 'compatibility_error' }).optional(),
      /** CC100 order number detected at commissioning (`shared/cc100-variants.ts`); copied from the session on claim. */
      controllerModel: wagoControllerModelField(),
      createdAt: f.string({ column: 'created_at' }),
      updatedAt: f.string({ column: 'updated_at' }),
    },
    {
      physicalName: 'plugin_wago_controllers',
      indexes: [{ name: 'UQ_plugin_wago_controllers_hardware_id', fields: ['hardwareId'], unique: true }],
    },
  ),
  settings: table(
    {
      id: f.id(),
      defaultMqttServerId: f.integer({ column: 'default_mqtt_server_id' }).optional(),
      /** Set by an administrator; only its MQTT segments are validated. */
      operationalPrefix: f.text({ column: 'operational_prefix' }).withDefault('attraccess/wago'),
    },
    { physicalName: 'plugin_wago_settings' },
  ),
  enrollments: table(
    {
      id: f.id(),
      mqttServerId: f.integer({ column: 'mqtt_server_id' }),
      hardwareId: f.text({ column: 'hardware_id' }),
      secretHash: f.string({ column: 'secret_hash' }),
      identity: f.string(),
      createdAt: f.string({ column: 'created_at' }),
      expiresAt: f.string({ column: 'expires_at' }),
      consumedAt: f.string({ column: 'consumed_at' }).optional(),
      revokedAt: f.string({ column: 'revoked_at' }).optional(),
    },
    {
      physicalName: 'plugin_wago_enrollments',
      indexes: [
        { name: 'UQ_plugin_wago_enrollments_secret_hash', fields: ['secretHash'], unique: true },
        { name: 'IDX_plugin_wago_enrollments_active', fields: ['consumedAt', 'expiresAt'] },
      ],
    },
  ),
  configurationDrafts: table(
    {
      id: f.id(),
      controllerId: f.integer({ column: 'controller_id' }),
      snapshot: f.text(),
      presetProvenance: f.text({ column: 'preset_provenance' }).optional(),
      updatedAt: f.string({ column: 'updated_at' }),
    },
    {
      physicalName: 'plugin_wago_configuration_drafts',
      indexes: [{ name: 'UQ_plugin_wago_configuration_drafts_controller_id', fields: ['controllerId'], unique: true }],
    },
  ),
  configurationRevisions: table(
    {
      id: f.id(),
      controllerId: f.integer({ column: 'controller_id' }),
      revision: f.integer(),
      snapshot: f.text(),
      presetProvenance: f.text({ column: 'preset_provenance' }).optional(),
      contentHash: f.string({ column: 'content_hash' }),
      state: f.string(),
      rejectionErrors: f.text({ column: 'rejection_errors' }).optional(),
      publishedAt: f.string({ column: 'published_at' }),
      reportedAt: f.string({ column: 'reported_at' }).optional(),
    },
    {
      physicalName: 'plugin_wago_configuration_revisions',
      indexes: [
        {
          name: 'UQ_plugin_wago_configuration_revisions_controller_revision',
          fields: ['controllerId', 'revision'],
          unique: true,
        },
        { name: 'IDX_plugin_wago_configuration_revisions_controller', fields: ['controllerId', 'revision'] },
      ],
    },
  ),
  commissioningSessions: table(
    {
      id: f.id(),
      hardwareId: f.string({ column: 'hardware_id' }),
      mqttServerId: f.integer({ column: 'mqtt_server_id' }),
      targetHost: f.string({ column: 'target_host' }),
      hostKeyFingerprint: f.string({ column: 'host_key_fingerprint' }),
      /** The pinned key's type label (Ed25519, ECDSA or RSA); null for sessions scanned before storage version 4. */
      hostKeyType: f.string({ column: 'host_key_type' }).optional(),
      /** CC100 order number read from the controller's device tree when delivery inspects it. */
      controllerModel: wagoControllerModelField(),
      /** The firmware version the setup read from the controller. */
      firmwareBaseline: f.text({ column: 'firmware_baseline' }),
      controllerName: f.text({ column: 'controller_name' }).optional(),
      state: f.string(),
      enrollmentExpiresAt: f.string({ column: 'enrollment_expires_at' }).optional(),
      enrollmentId: f.integer({ column: 'enrollment_id' }).optional(),
      pairingCode: f.string({ column: 'pairing_code' }).optional(),
      deliveryToken: f.string({ column: 'delivery_token' }).optional(),
      /** JSON document of the initiating principal. */
      initiatingPrincipal: f.text({ column: 'initiating_principal' }).optional(),
      /** Last attempted delivery's digest for observation only; never used to choose the next bundle. */
      runtimeArtifactDigest: f.string({ column: 'runtime_artifact_digest' }).optional(),
      managementControllerId: f.integer({ column: 'management_controller_id' }).optional(),
      dockerProvisionToken: f.string({ column: 'docker_provision_token' }).optional(),
      progressStep: f.string({ column: 'progress_step' }).optional(),
      createdAt: f.string({ column: 'created_at' }),
      updatedAt: f.string({ column: 'updated_at' }),
      /** Encrypted private key of the temporary root login a running or retryable setup uses. */
      setupKey: f.text({ column: 'setup_key' }).optional(),
      /** When the controller was first changed; from then on a failure or a stop no longer leaves it as it was. */
      erasedAt: f.string({ column: 'erased_at' }).optional(),
      stopRequestedAt: f.string({ column: 'stop_requested_at' }).optional(),
      stepStartedAt: f.string({ column: 'step_started_at' }).optional(),
      /** JSON document of the `SetupFailure`. */
      failure: f.text().optional(),
      /** 1 when the setup registered the controller itself, so stopping it removes the registration again. */
      createdDevice: f.integer({ column: 'created_device' }).optional(),
    },
    { physicalName: 'plugin_wago_commissioning_sessions' },
  ),
  /** How Attraccess reaches a controller. Never serialize this row or its encrypted envelope. */
  managedAccess: table(
    {
      sessionId: f.integer({ column: 'session_id' }),
      controllerId: f.integer({ column: 'controller_id' }).optional(),
      host: f.string(),
      fingerprint: f.string(),
      state: f.string(),
      encryptedCredentials: f.text({ column: 'encrypted_credentials' }),
    },
    {
      physicalName: 'plugin_wago_managed_access',
      primaryKey: ['sessionId'],
      indexes: [{ name: 'wago_managed_controller', fields: ['controllerId'] }],
    },
  ),
  /** Shared by setup, removal and changes; keyed by pinned device identity. */
  deviceOperations: table(
    {
      fingerprint: f.string(),
      owner: f.string().optional(),
      leaseUntil: f.timestamp({ column: 'lease_until' }).optional(),
    },
    { physicalName: 'plugin_wago_device_operations', primaryKey: ['fingerprint'] },
  ),
  /** What an update or a connection change is doing, or how it failed. One row per controller and kind. */
  controllerChanges: table(
    {
      controllerId: f.integer({ column: 'controller_id' }),
      kind: f.string(),
      state: f.string(),
      /** JSON document of the change. */
      metadata: f.text(),
      updatedAt: f.string({ column: 'updated_at' }),
    },
    {
      primaryKey: ['controllerId', 'kind'],
      foreignKeys: [
        { fields: ['controllerId'], references: 'controllers', referencedFields: ['id'], onDelete: 'cascade' },
      ],
    },
  ),
  /**
   * MQTT servers that may still hold an old login of the controller. An entry is removed once that login is deleted
   * there; until then the user is told about it.
   */
  mqttCredentialRetirements: table(
    {
      controllerId: f.integer({ column: 'controller_id' }),
      mqttServerId: f.integer({ column: 'mqtt_server_id' }),
    },
    {
      physicalName: 'plugin_wago_mqtt_credential_retirements',
      primaryKey: ['controllerId', 'mqttServerId'],
      foreignKeys: [
        { fields: ['controllerId'], references: 'controllers', referencedFields: ['id'], onDelete: 'cascade' },
      ],
    },
  ),
};

/** The largest controller sequence `lastSequence` (`decimal(15, 0)`) stores; epoch milliseconds stay far below it. */
export const MAX_STORED_SEQUENCE = 999_999_999_999_999;

/** The lease deadline column that storage version 2 puts in place of the baseline's integer one. */
export const wagoLeaseDeadlineField = wagoTables.deviceOperations.fields.leaseUntil;

/** The controller sequence column that storage version 3 puts in place of the baseline's integer one. */
export const wagoControllerSequenceField = wagoTables.controllers.fields.lastSequence;

/** The columns storage version 4 adds. */
export const wagoVariantFields = {
  controllerModel: wagoTables.controllers.fields.controllerModel,
  sessionModel: wagoTables.commissioningSessions.fields.controllerModel,
  sessionHostKeyType: wagoTables.commissioningSessions.fields.hostKeyType,
};

/** The columns storage version 5 adds for the repeatable setup attempt. */
export const wagoSetupFields = {
  setupKey: wagoTables.commissioningSessions.fields.setupKey,
  erasedAt: wagoTables.commissioningSessions.fields.erasedAt,
  stopRequestedAt: wagoTables.commissioningSessions.fields.stopRequestedAt,
  stepStartedAt: wagoTables.commissioningSessions.fields.stepStartedAt,
  failure: wagoTables.commissioningSessions.fields.failure,
  createdDevice: wagoTables.commissioningSessions.fields.createdDevice,
};

/**
 * Baseline version 1 exactly as released: both lease deadlines and the controller sequence were integers with default
 * 0, and no table had the variant columns. Adoption of a 1.x database and fresh installs create this layout first;
 * versions 2 and 3 then replace those columns and version 4 adds the variant columns.
 */
const { controllerModel: _controllerModel, ...baselineControllerFields } = wagoTables.controllers.fields;
const {
  controllerModel: _sessionModel,
  hostKeyType: _hostKeyType,
  setupKey: _setupKey,
  erasedAt: _erasedAt,
  stopRequestedAt: _stopRequestedAt,
  stepStartedAt: _stepStartedAt,
  failure: _failure,
  createdDevice: _createdDevice,
  ...keptSessionFields
} = wagoTables.commissioningSessions.fields;

/** Columns of the baseline that storage version 6 removes, per table. */
export const wagoRemovedFields = {
  commissioningSessions: {
    dockerProvisionState: f.string({ column: 'docker_provision_state' }).optional(),
    platformReport: f.text({ column: 'platform_report' }).optional(),
    codesysState: f.string({ column: 'codesys_state' }).optional(),
    progressPercent: f.integer({ column: 'progress_percent' }).optional(),
    progressDetail: f.text({ column: 'progress_detail' }).optional(),
    auditLog: f.text({ column: 'audit_log' }),
    failureReason: f.text({ column: 'failure_reason' }).optional(),
  },
  managedAccess: {
    token: f.string(),
    keyFingerprint: f.string({ column: 'key_fingerprint' }),
  },
  configurationDrafts: {
    reviewedHash: f.string({ column: 'reviewed_hash' }).optional(),
  },
  configurationRevisions: {
    rejectionAcknowledgedAt: f.string({ column: 'rejection_acknowledged_at' }).optional(),
    rejectionAcknowledgedBy: f.integer({ column: 'rejection_acknowledged_by' }).optional(),
  },
};

const withRemoved = <T extends { fields: object }>(definition: T, removed: object) => ({
  ...definition,
  fields: { ...definition.fields, ...removed },
});

const { controllerChanges: _controllerChanges, ...keptTables } = wagoTables;

const cascadesWithController = [
  { fields: ['controllerId'], references: 'controllers', referencedFields: ['id'], onDelete: 'cascade' as const },
];

/** Tables of the baseline that storage version 6 removes. */
const removedTables = {
  runtimeUpdates: table(
    {
      controllerId: f.integer({ column: 'controller_id' }),
      metadata: f.text().optional(),
    },
    { physicalName: 'plugin_wago_runtime_updates', primaryKey: ['controllerId'] },
  ),
  credentialRotations: table(
    {
      controllerId: f.integer({ column: 'controller_id' }),
      revision: f.integer(),
      credentialEpoch: f.string({ column: 'credential_epoch' }),
      phase: f.string(),
      mqttServerId: f.integer({ column: 'mqtt_server_id' }),
      prefix: f.text(),
      token: f.string(),
      encryptedCredentials: f.text({ column: 'encrypted_credentials' }).optional(),
    },
    {
      physicalName: 'plugin_wago_credential_rotations',
      primaryKey: ['controllerId'],
      foreignKeys: cascadesWithController,
    },
  ),
  networkChanges: table(
    {
      controllerId: f.integer({ column: 'controller_id' }),
      sessionId: f.integer({ column: 'session_id' }),
      fingerprint: f.string(),
      targetHost: f.string({ column: 'target_host' }),
      mqttServerId: f.integer({ column: 'mqtt_server_id' }).optional(),
      phase: f.string(),
      failure: f.text().optional(),
      encryptedPayload: f.text({ column: 'encrypted_payload' }).optional(),
      updatedAt: f.string({ column: 'updated_at' }),
    },
    {
      physicalName: 'plugin_wago_network_changes',
      primaryKey: ['controllerId'],
      foreignKeys: cascadesWithController,
    },
  ),
};

/** The names of the tables storage version 6 removes. */
export const wagoRemovedTables = ['runtimeUpdates', 'management', 'credentialRotations', 'networkChanges'];

export const wagoBaselineTables = {
  ...keptTables,
  ...removedTables,
  configurationDrafts: withRemoved(wagoTables.configurationDrafts, wagoRemovedFields.configurationDrafts),
  configurationRevisions: withRemoved(wagoTables.configurationRevisions, wagoRemovedFields.configurationRevisions),
  managedAccess: withRemoved(wagoTables.managedAccess, wagoRemovedFields.managedAccess),
  controllers: {
    ...wagoTables.controllers,
    fields: {
      ...baselineControllerFields,
      lastSequence: f.integer({ column: 'last_sequence' }).withDefault(0),
    },
  },
  commissioningSessions: withRemoved(
    { ...wagoTables.commissioningSessions, fields: keptSessionFields },
    wagoRemovedFields.commissioningSessions,
  ),
  deviceOperations: table(
    {
      fingerprint: f.string(),
      owner: f.string().optional(),
      leaseUntil: f.integer({ column: 'lease_until' }).withDefault(0),
    },
    { physicalName: 'plugin_wago_device_operations', primaryKey: ['fingerprint'] },
  ),
  management: table(
    {
      controllerId: f.integer({ column: 'controller_id' }),
      metadataJson: f.text({ column: 'metadata_json' }).optional(),
      encryptedPrivateKey: f.text({ column: 'encrypted_private_key' }).optional(),
      leaseOwner: f.string({ column: 'lease_owner' }).optional(),
      leaseUntil: f.integer({ column: 'lease_until' }).withDefault(0),
    },
    { physicalName: 'plugin_wago_management', primaryKey: ['controllerId'] },
  ),
};
