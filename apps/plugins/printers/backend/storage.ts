// The plugin's own tables. The provider key and `printers.id` (as a string) are stored in flows: neither may change.
import { definePluginStorage, f, step, table, type PluginStorageRow } from '@attraccess/plugins-backend-sdk';
import { MAX_STAMP } from '../shared/slicer/revision';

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

/** The id of the client's write that last changed the row's content; see `shared/slicer/revision`. */
const writeId = () => f.string({ column: 'write_id', length: MAX_STAMP }).optional();

const fileColumns = {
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
};
/** Printer slot per filament, for files sliced here: what the person chose in the slicer. */
const slotMapping = f.json({ column: 'slot_mapping' }).optional();
/**
 * Set for a result of the slicer: the file (`sliceProjects`) it was sliced from. `printerId` is the printer it was
 * sliced for; `input` and `setup` stand for the plate and the printer's slicing setup it was made from.
 */
const projectId = f.integer({ column: 'project_id' }).optional();
const input = f.string({ length: 64 }).optional();
const setup = f.string({ length: 64 }).optional();
/** `Made`: the nozzle, plate and profiles a result was sliced with. */
const made = f.json().optional();
const fileConstraints = {
  indexes: [{ fields: ['printerId' as const, 'userId' as const] }],
  foreignKeys: [
    { fields: ['printerId' as const], references: 'printers', referencedFields: ['id'], onDelete: 'cascade' as const },
  ],
};

/** As the baseline created it; a migration must not know of columns a later one adds. */
const filesBaseline = table(fileColumns, fileConstraints);
const files = table(
  { ...fileColumns, slotMapping, projectId, input, setup, made },
  { ...fileConstraints, indexes: [...fileConstraints.indexes, { fields: ['userId'] }, { fields: ['projectId'] }] },
);

/** The printers a file is offered on: all a person named for an uploaded file, the one of a result. */
const filePrinters = table(
  {
    id: f.id(),
    fileId: f.integer({ column: 'file_id' }),
    printerId: f.integer({ column: 'printer_id' }),
  },
  {
    indexes: [{ fields: ['fileId', 'printerId'], unique: true }, { fields: ['printerId'] }],
    foreignKeys: [
      { fields: ['fileId'], references: 'files', referencedFields: ['id'], onDelete: 'cascade' },
      { fields: ['printerId'], references: 'printers', referencedFields: ['id'], onDelete: 'cascade' },
    ],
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

/** The connection to the slicer sidecar and the limits of slicing (one row, id 1). */
const slicerSettings = table(
  {
    id: f.integer(),
    url: f.string({ length: 500 }).optional(),
    /** The sidecar's token, encrypted with `context.secrets`. */
    credential: f.text().optional(),
    concurrency: f.integer(),
    timeoutMinutes: f.integer({ column: 'timeout_minutes' }),
    maxModelMb: f.integer({ column: 'max_model_mb' }),
    /** Null: keep unused models for ever. */
    retentionDays: f.integer({ column: 'retention_days' }).optional(),
  },
  { primaryKey: ['id'] },
);

const printerSlicing = table(
  {
    printerId: f.integer({ column: 'printer_id' }),
    membersMaySlice: f.boolean({ column: 'members_may_slice' }).withDefault(true),
    membersAdvanced: f.boolean({ column: 'members_advanced' }).withDefault(true),
    /** `SlicingSetup`: which profiles the printer slices with. */
    setup: f.json().optional(),
    /** `MachineCache`: what its printer profiles say, so the editor also works while the slicer is unreachable. */
    machine: f.json().optional(),
  },
  {
    primaryKey: ['printerId'],
    foreignKeys: [{ fields: ['printerId'], references: 'printers', referencedFields: ['id'], onDelete: 'cascade' }],
  },
);

const slicerProfileColumns = {
  id: f.id(),
  kind: f.string({ length: 16 }),
  name: f.string({ length: 255 }),
  content: f.json(),
  createdAt: f.timestamp({ column: 'created_at' }).withDefault({ now: true }),
};
/** `ProfileInfo`: what the slicer made of it; null while it could not be asked. */
const profileInfo = f.json().optional();
const slicerProfilesBaseline = table(slicerProfileColumns);
/** OrcaSlicer profiles a manager imported. */
const slicerProfiles = table({ ...slicerProfileColumns, info: profileInfo });

/** What OrcaSlicer's own profiles for one printer profile say. Printers of the same model share it. */
const slicerMachines = table(
  {
    /** `<vendor>/<printer profile>`. */
    key: f.string({ length: 300 }),
    /** `BuiltinProfiles`. */
    profiles: f.json(),
    fetchedAt: f.timestamp({ column: 'fetched_at' }),
  },
  { primaryKey: ['key'] },
);

/** A file of a person in the slicer: the models and what is the same on every printer. */
const sliceProjects = table(
  {
    id: f.id(),
    userId: f.integer({ column: 'user_id' }),
    name: f.string({ length: 255 }),
    /** `StoredMesh[]`; the geometry is in the plugin's data folder. */
    meshes: f.json(),
    /** `CommonObject[]`. */
    objects: f.json(),
    /** `CommonChoices`. */
    choices: f.json(),
    writeId: writeId(),
    /** The printer it was last opened for. */
    lastPrinterId: f.integer({ column: 'last_printer_id' }).optional(),
    createdAt: f.timestamp({ column: 'created_at' }).withDefault({ now: true }),
    /** Opened, sliced or printed. */
    lastUsedAt: f.timestamp({ column: 'last_used_at' }),
  },
  { indexes: [{ fields: ['userId'] }, { fields: ['lastUsedAt'] }] },
);

const slicePlateColumns = {
  id: f.id(),
  projectId: f.integer({ column: 'project_id' }),
  printerId: f.integer({ column: 'printer_id' }),
  /** `Record<objectId, PlateSpot>`. */
  spots: f.json(),
  /** The settings of "More options" that belong to the printer. */
  advanced: f.json(),
  writeId: writeId(),
  usedAt: f.timestamp({ column: 'used_at' }),
};
/** `PrinterChoices`: the nozzle, the plate and the profiles; null: all as usual. */
const plateChoices = f.json().optional();
const slicePlateConstraints = {
  indexes: [{ fields: ['projectId' as const, 'printerId' as const], unique: true }, { fields: ['printerId' as const] }],
  foreignKeys: [
    {
      fields: ['projectId' as const],
      references: 'sliceProjects',
      referencedFields: ['id'],
      onDelete: 'cascade' as const,
    },
    { fields: ['printerId' as const], references: 'printers', referencedFields: ['id'], onDelete: 'cascade' as const },
  ],
};
const slicePlatesBaseline = table({ ...slicePlateColumns, material: f.string().optional() }, slicePlateConstraints);
/** What one printer has of its own of a file: where the objects stand on it, and its settings. */
const slicePlates = table({ ...slicePlateColumns, choices: plateChoices }, slicePlateConstraints);

const sliceJobs = table(
  {
    id: f.id(),
    projectId: f.integer({ column: 'project_id' }),
    printerId: f.integer({ column: 'printer_id' }),
    userId: f.integer({ column: 'user_id' }),
    /** `waiting`, `running`, `done`, `failed` or `cancelled`. */
    state: f.string({ length: 16 }),
    /** 1…concurrency while the job runs, unique: the limit holds across API instances. */
    slot: f.integer().optional(),
    /** Renewed while an instance works on the job; a job that falls silent has lost its instance. */
    heartbeatAt: f.timestamp({ column: 'heartbeat_at' }).optional(),
    /** `Localized`. */
    error: f.json().optional(),
    /** Fingerprints of the plate and of the printer's setup the job was queued with. */
    input: f.string({ length: 64 }),
    setup: f.string({ length: 64 }),
    /** Whether the person may use "More options" on this printer. */
    advanced: f.boolean().withDefault(false),
    /** Name of the picture of the plate the browser sent with the request. */
    picture: f.uuid().optional(),
    /** `JobResult` of a finished job. */
    result: f.json().optional(),
    /** The kept file of the result. */
    fileId: f.integer({ column: 'file_id' }).optional(),
    createdAt: f.timestamp({ column: 'created_at' }).withDefault({ now: true }),
  },
  {
    indexes: [
      { fields: ['slot'], unique: true },
      { fields: ['state'] },
      { fields: ['projectId', 'printerId'] },
      { fields: ['userId'] },
    ],
    foreignKeys: [
      { fields: ['projectId'], references: 'sliceProjects', referencedFields: ['id'], onDelete: 'cascade' },
    ],
  },
);

/** What a maker's error numbers mean, per language. */
const errorTexts = table(
  {
    language: f.string({ length: 8 }),
    /** `ErrorList`; null until it was downloaded once. */
    entries: f.json().optional(),
    fetchedAt: f.timestamp({ column: 'fetched_at' }).optional(),
    attemptedAt: f.timestamp({ column: 'attempted_at' }),
    /** Names the last attempt: of several API instances, one downloads. */
    claim: f.uuid(),
  },
  { primaryKey: ['language'] },
);

export const printersStorage = definePluginStorage({
  tables: {
    printers,
    prints,
    files,
    settings,
    slicerSettings,
    printerSlicing,
    slicerProfiles,
    slicerMachines,
    sliceProjects,
    slicePlates,
    sliceJobs,
    filePrinters,
    errorTexts,
  },
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: [
        step.createTable('printers', printers),
        step.createTable('prints', prints),
        step.createTable('files', filesBaseline),
        step.createTable('settings', settings),
      ],
    },
    {
      version: 2,
      name: 'slicer',
      steps: [
        step.addColumn('files', 'slotMapping', slotMapping),
        step.addColumn('files', 'projectId', projectId),
        step.addColumn('files', 'input', input),
        step.addColumn('files', 'setup', setup),
        step.addIndex('files', { fields: ['userId'] }),
        step.addIndex('files', { fields: ['projectId'] }),
        step.createTable('filePrinters', filePrinters),
        step.createTable('slicerSettings', slicerSettings),
        step.createTable('printerSlicing', printerSlicing),
        step.createTable('slicerProfiles', slicerProfilesBaseline),
        step.createTable('sliceProjects', sliceProjects),
        step.createTable('slicePlates', slicePlatesBaseline),
        step.createTable('sliceJobs', sliceJobs),
      ],
      // Files of before are offered on the one printer they were uploaded to.
      data: async ({ tables }) => {
        let after = 0;
        let batch: { id: number; printerId: number }[] = [];
        do {
          batch = (await tables['files'].find({
            where: { id: { gt: after } },
            orderBy: [{ field: 'id' }],
            limit: 200,
          })) as typeof batch;
          for (const { id, printerId } of batch) await tables['filePrinters'].insert({ fileId: id, printerId });
          after = batch.at(-1)?.id ?? after;
        } while (batch.length === 200);
      },
    },
    {
      version: 3,
      name: 'error texts and slicing choices',
      steps: [
        step.createTable('errorTexts', errorTexts),
        step.addColumn('files', 'made', made),
        step.addColumn('slicerProfiles', 'info', profileInfo),
        step.createTable('slicerMachines', slicerMachines),
        step.dropColumn('slicePlates', 'material'),
        step.addColumn('slicePlates', 'choices', plateChoices),
      ],
      // Slicing settings and results have a new form. Printers, models and uploaded files stay; slicing is set up again.
      data: async ({ tables }) => {
        await tables['printerSlicing'].update({}, { setup: null, machine: null });
        await tables['sliceJobs'].delete({});
        await tables['slicePlates'].delete({});
        await tables['files'].delete({ projectId: { isNull: false } });
      },
    },
  ],
});

export type PrinterRow = PluginStorageRow<typeof printers>;
export type PrintRow = PluginStorageRow<typeof prints>;
export type FileRow = PluginStorageRow<typeof files>;
export type SettingsRow = PluginStorageRow<typeof settings>;
export type SlicerSettingsRow = PluginStorageRow<typeof slicerSettings>;
export type PrinterSlicingRow = PluginStorageRow<typeof printerSlicing>;
export type SlicerMachineRow = PluginStorageRow<typeof slicerMachines>;
export type SlicerProfileRow = PluginStorageRow<typeof slicerProfiles>;
export type SliceProjectRow = PluginStorageRow<typeof sliceProjects>;
export type SliceJobRow = PluginStorageRow<typeof sliceJobs>;
export type SlicePlateRow = PluginStorageRow<typeof slicePlates>;
export type FilePrinterRow = PluginStorageRow<typeof filePrinters>;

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
  /** The printer was told to start and did not answer: it may print after all. */
  unconfirmed?: boolean;
  /** When it was made or last renewed. */
  at: string;
}
