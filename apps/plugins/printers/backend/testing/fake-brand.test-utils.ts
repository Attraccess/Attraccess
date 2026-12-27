// A printer brand whose printer the test drives directly: what it reports, what it was told to do.
import {
  offlineSnapshot,
  type Capability,
  type CommandResult,
  type DriverConfig,
  type PrinterCommand,
  type PrinterConnection,
  type PrinterDriver,
  type PrinterSnapshot,
  type TestResult,
} from '../drivers/contract';

export const ALL_CAPABILITIES: Capability[] = [
  'pause',
  'cancel',
  'start',
  'upload',
  'files',
  'camera',
  'light',
  'materials',
];

export const reachable = (patch: Partial<PrinterSnapshot> = {}): PrinterSnapshot => ({
  ...offlineSnapshot(new Set(ALL_CAPABILITIES)),
  online: true,
  state: 'idle',
  controllable: true,
  ...patch,
});

export class FakePrinterDevice {
  /** One per API instance that keeps a connection. */
  private readonly sinks = new Set<(snapshot: PrinterSnapshot) => void>();
  snapshot: PrinterSnapshot = offlineSnapshot();
  readonly commands: PrinterCommand[] = [];
  readonly uploads: string[] = [];
  result: CommandResult = { outcome: 'confirmed' };
  metadata: { grams: number | null } | null = null;
  image: Buffer | null = null;
  config: DriverConfig | null = null;

  /** Replaces what the printer says with `patch` on top of what it said before. */
  report(patch: Partial<PrinterSnapshot>): void {
    this.snapshot = { ...(this.snapshot.online ? this.snapshot : reachable()), ...patch };
    this.tell();
  }

  printing(fileName: string, patch: Partial<PrinterSnapshot> = {}): void {
    this.report({
      state: 'printing',
      progress: 0,
      job: { id: null, fileName, filePath: null },
      measuredGrams: null,
      ...patch,
    });
  }

  cutOff(): void {
    this.snapshot = offlineSnapshot(this.snapshot.capabilities);
    this.tell();
  }

  private tell(): void {
    for (const sink of [...this.sinks]) sink(this.snapshot);
  }

  connection(config: DriverConfig, sink: (snapshot: PrinterSnapshot) => void): PrinterConnection {
    this.config = config;
    this.sinks.add(sink);
    if (this.snapshot.online) sink(this.snapshot);
    return {
      snapshot: () => this.snapshot,
      execute: async (command) => {
        this.commands.push(command);
        return this.result;
      },
      listFiles: async () => [],
      deleteFile: async () => undefined,
      uploadFile: async (_path, fileName) => {
        this.uploads.push(fileName);
        return `/files/${fileName}`;
      },
      jobMetadata: async () =>
        this.metadata && { grams: this.metadata.grams, durationSeconds: null, materialType: null, printerModel: null },
      cameraSnapshot: async () => this.image && { contentType: 'image/jpeg', data: this.image },
      close: async () => {
        this.sinks.delete(sink);
      },
    };
  }
}

/** Printers by host name; `test` answers for the host, `ok` unless set otherwise. */
export class FakeBrand {
  /** `id`: the real brand the plugin takes its printers for. */
  constructor(private readonly id: PrinterDriver['id'] = 'moonraker') {}

  readonly devices = new Map<string, FakePrinterDevice>();
  readonly tests = new Map<string, Partial<TestResult>>();
  readonly tested: DriverConfig[] = [];

  device(host: string): FakePrinterDevice {
    let device = this.devices.get(host);
    if (!device) this.devices.set(host, (device = new FakePrinterDevice()));
    return device;
  }

  readonly driver: PrinterDriver = {
    id: this.id,
    name: 'Fake',
    setup: [
      { key: 'host', label: { en: 'Address', de: 'Adresse' }, type: 'text', required: true },
      { key: 'apiKey', label: { en: 'Key', de: 'Schlüssel' }, type: 'password', required: false, secret: true },
    ],
    description: { en: 'Fake', de: 'Fake' },
    steps: [],
    statusOnlyHelp: { en: 'Allow control.', de: 'Steuerung erlauben.' },
    defaultPort: 7125,
    fileExtensions: ['.gcode', '.3mf'],
    test: async (config) => {
      this.tested.push(config);
      return { result: 'ok', serial: config.host, name: 'Fake', model: null, ...this.tests.get(config.host) };
    },
    connect: (config, _context, sink) => this.device(config.host).connection(config, sink),
  };
}
