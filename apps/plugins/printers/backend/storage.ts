// The plugin's own tables. The provider key and `printers.id` (as a string) are stored in flows: neither may change.
import { definePluginStorage, f, step, table, type PluginStorageRow } from '@attraccess/plugins-backend-sdk';

const printers = table(
  {
    id: f.id(),
    name: f.string(),
    driver: f.string({ length: 32 }),
    host: f.string(),
    port: f.integer().optional(),
    /** Not secret driver options (serial, username). */
    options: f.json(),
    /** JSON of the secrets, encrypted with `context.secrets`. */
    secrets: f.text(),
    pinnedCertificate: f.string({ column: 'pinned_certificate' }).optional(),
    /** Stable hardware identity, or null when the printer tells none. */
    serial: f.string().optional(),
    /** `driver:host:port`: the same printer is not added twice. */
    addressKey: f.string({ column: 'address_key', length: 400 }),
    model: f.string().optional(),
    resourceId: f.integer({ column: 'resource_id' }).optional(),
    membersControl: f.boolean({ column: 'members_control' }).withDefault(true),
    membersUpload: f.boolean({ column: 'members_upload' }).withDefault(true),
    membersCamera: f.boolean({ column: 'members_camera' }).withDefault(true),
    /** `none`, `notify` or `pause`. */
    noSessionAction: f.string({ column: 'no_session_action', length: 16 }).withDefault('none'),
    blockOnError: f.boolean({ column: 'block_on_error' }).withDefault(true),
    blockOnOffline: f.boolean({ column: 'block_on_offline' }).withDefault(false),
    /** Counters that only grow. */
    materialTotalMg: f.integer({ column: 'material_total_mg' }).withDefault(0),
    printSeconds: f.integer({ column: 'print_seconds' }).withDefault(0),
    /** A start through Attraccess that the printer has not reported yet. */
    pendingStart: f.json({ column: 'pending_start' }).optional(),
    /** Names that start: only the one who made it renews or removes it. */
    startToken: f.uuid({ column: 'start_token' }).optional(),
    /** When an API instance last had contact; kept only while a missing printer blocks its machine. */
    lastSeenAt: f.timestamp({ column: 'last_seen_at' }).optional(),
    createdAt: f.timestamp({ column: 'created_at' }).withDefault({ now: true }),
  },
  {
    indexes: [
      { fields: ['addressKey'], unique: true },
      { fields: ['serial'], unique: true },
      { fields: ['resourceId'], unique: true },
    ],
  },
);

const prints = table(
  {
    id: f.id(),
    printerId: f.integer({ column: 'printer_id' }),
    resourceId: f.integer({ column: 'resource_id' }).optional(),
    userId: f.integer({ column: 'user_id' }).optional(),
    usageId: f.integer({ column: 'usage_id' }).optional(),
    fileName: f.string({ column: 'file_name', length: 500 }),
    jobKey: f.string({ column: 'job_key' }).optional(),
    /** The printer id while the print runs, unique: there is at most one open print per printer. */
    openKey: f.string({ column: 'open_key', length: 64 }).optional(),
    state: f.string({ length: 16 }),
    /** `finished`, `cancelled`, `failed` or `unknown`; null while the print runs. */
    result: f.string({ length: 16 }).optional(),
    progress: f.integer().withDefault(0),
    /** `progress` when the printer began to extrude, when its percentage counts the start routine too. */
    startProgress: f.integer({ column: 'start_progress' }).optional(),
    startedAt: f.timestamp({ column: 'started_at' }),
    endedAt: f.timestamp({ column: 'ended_at' }).optional(),
    /** Grams of the whole file in milligrams, when known. */
    fileMg: f.integer({ column: 'file_mg' }).optional(),
    /** Material used by this print so far in milligrams; null when nobody can say. */
    usedMg: f.integer({ column: 'used_mg' }).optional(),
    /** The printer measured `usedMg` itself; otherwise it is estimated. */
    measured: f.boolean().withDefault(false),
    /** How much of `usedMg` the printer's counter holds already. */
    countedMg: f.integer({ column: 'counted_mg' }).withDefault(0),
    printingSeconds: f.integer({ column: 'printing_seconds' }).withDefault(0),
    /** Set while the printer prints, the time up to which `printingSeconds` counts. */
    countedUntil: f.timestamp({ column: 'counted_until' }).optional(),
    pauses: f.integer().withDefault(0),
    notifiedAt: f.timestamp({ column: 'notified_at' }).optional(),
    policyHandledAt: f.timestamp({ column: 'policy_handled_at' }).optional(),
  },
  {
    indexes: [
      { fields: ['openKey'], unique: true },
      { fields: ['printerId', 'startedAt'] },
      { fields: ['userId'] },
      { fields: ['usageId'] },
      { fields: ['endedAt'] },
    ],
    foreignKeys: [{ fields: ['printerId'], references: 'printers', referencedFields: ['id'], onDelete: 'cascade' }],
  },
);

const files = table(
  {
    id: f.id(),
    printerId: f.integer({ column: 'printer_id' }),
    userId: f.integer({ column: 'user_id' }),
    name: f.string({ length: 255 }),
    /** Name of the stored file in the plugin's data folder. */
    storedName: f.uuid({ column: 'stored_name' }),
    sizeBytes: f.integer({ column: 'size_bytes' }),
    printerModel: f.string({ column: 'printer_model' }).optional(),
    /** The plates without their preview pictures. */
    plates: f.json(),
    createdAt: f.timestamp({ column: 'created_at' }).withDefault({ now: true }),
  },
  {
    indexes: [{ fields: ['printerId', 'userId'] }],
    foreignKeys: [{ fields: ['printerId'], references: 'printers', referencedFields: ['id'], onDelete: 'cascade' }],
  },
);

const settings = table(
  {
    id: f.integer(),
    /** Null: keep the history. */
    retentionDays: f.integer({ column: 'retention_days' }).optional(),
    maxUploadMb: f.integer({ column: 'max_upload_mb' }),
  },
  { primaryKey: ['id'] },
);

export const printersStorage = definePluginStorage({
  tables: { printers, prints, files, settings },
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: [
        step.createTable('printers', printers),
        step.createTable('prints', prints),
        step.createTable('files', files),
        step.createTable('settings', settings),
      ],
    },
  ],
});

export type PrinterRow = PluginStorageRow<typeof printers>;
export type PrintRow = PluginStorageRow<typeof prints>;
export type FileRow = PluginStorageRow<typeof files>;
export type SettingsRow = PluginStorageRow<typeof settings>;

export type NoSessionAction = 'none' | 'notify' | 'pause';
export const NO_SESSION_ACTIONS: readonly NoSessionAction[] = ['none', 'notify', 'pause'];

export type PrintResult = 'finished' | 'cancelled' | 'failed' | 'unknown';

/** What Attraccess remembers of a start until the printer reports the job. */
export interface PendingStart {
  userId: number | null;
  usageId: number | null;
  fileName: string;
  /** Where the printer stored the file, once it is there. */
  path?: string;
  fileMg: number | null;
  /** When it was made or last renewed. */
  at: string;
}
