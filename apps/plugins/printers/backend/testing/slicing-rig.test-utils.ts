// The slicer page's routes over the real services, with a sidecar that answers without OrcaSlicer.
import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Readable } from 'node:stream';
import type { PlateType } from '../../shared/slicer/options';
import type { JobView, SlicingSetup } from '../../shared/slicer/types';
import { SlicerController } from '../api/slicer.controller';
import { SlicerAccess } from '../slicer/access.service';
import { SlicerLibrary } from '../slicer/library.service';
import type { FileRow, PrinterRow, SliceJobRow } from '../storage';
import { FakeSlicer, TOKEN } from './fake-slicer.test-utils';
import { actor, PrinterRig, type RigOptions } from './rig.test-utils';

/** A tetrahedron of 20 mm as ASCII STL. */
export const STL = (() => {
  const [a, b, c, d] = ['0 0 0', '20 0 0', '0 20 0', '0 0 20'];
  const facet = (...v: string[]) =>
    `facet normal 0 0 0\nouter loop\n${v.map((p) => `vertex ${p}\n`).join('')}endloop\nendfacet\n`;
  return `solid t\n${facet(a, c, b)}${facet(a, b, d)}${facet(a, d, c)}${facet(b, c, d)}endsolid t\n`;
})();

export const builtin = (name: string) => ({ source: 'builtin' as const, vendor: 'Test', name });
export const SETUP: SlicingSetup = {
  nozzles: [
    {
      machine: builtin('machine'),
      processes: { fine: builtin('fine'), standard: builtin('standard'), fast: builtin('fast') },
    },
  ],
  nozzle: 'machine',
  plates: ['Textured PEI Plate'],
  plate: 'Textured PEI Plate',
  filaments: null,
};
/** The setup with another plate, or with several of which the first is the usual one. */
export const onPlates = (...plates: PlateType[]): SlicingSetup => ({ ...SETUP, plates, plate: plates[0] });

export const until = async (check: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('did not happen');
};

export const request = (id: number, body?: string | Buffer | Iterable<Buffer> | AsyncIterable<Buffer>) => {
  const chunks =
    body === undefined ? [] : typeof body === 'string' || Buffer.isBuffer(body) ? [Buffer.from(body)] : body;
  return Object.assign(Readable.from(chunks), { user: actor(id) }) as unknown as AuthenticatedRequest;
};

/**
 * The routes as a page of one printer uses them: each takes the printer first, so a test reads as what the person does.
 */
export const onPrinter = (api: SlicerController) => ({
  api,
  context: api.context.bind(api),
  list: (_printerId: number, req: AuthenticatedRequest) => api.list(undefined, req),
  create: async (printerId: number, name: string | undefined, req: AuthenticatedRequest) => {
    const { id } = await api.create(name, String(printerId), req);
    return api.view(id, String(printerId), req);
  },
  one: (printerId: number, id: number, req: AuthenticatedRequest) => api.view(id, String(printerId), req),
  /** As a page that was just loaded: a change that names no revision starts from the stored one. */
  update: async (
    printerId: number,
    id: number,
    body: Parameters<SlicerController['update']>[2],
    req: AuthenticatedRequest,
  ) => {
    const needs = (body.objects || body.choices) && body.revision === undefined;
    const revision = needs ? (await api.view(id, String(printerId), req)).revision : body.revision;
    return api.update(id, String(printerId), { ...body, revision }, req);
  },
  addModel: (printerId: number, id: number, name: string, req: AuthenticatedRequest, keep?: string) =>
    api.addModel(id, name, String(printerId), undefined, undefined, keep, req),
  remove: (_printerId: number, id: number, req: AuthenticatedRequest) => api.remove(id, req),
  mesh: (_printerId: number, id: number, meshId: string, req: AuthenticatedRequest, res: Headers) =>
    api.mesh(id, meshId, req, res),
  slice: (printerId: number, id: number, body: { revision?: string }, req: AuthenticatedRequest) =>
    api.slice(id, String(printerId), body.revision, req),
  job: (printerId: number, id: number, req: AuthenticatedRequest, res: { json(body: unknown): void }) =>
    api.job(id, String(printerId), req, res),
  cancel: (_printerId: number, id: number, jobId: number, req: AuthenticatedRequest) => api.cancel(id, jobId, req),
  toolpath: (
    printerId: number,
    id: number,
    jobId: number,
    detail: string | undefined,
    req: AuthenticatedRequest,
    res: Headers,
  ) => api.toolpath(id, jobId, String(printerId), detail, req, res),
});

type Headers = { setHeader(name: string, value: string): void };

/** User 1 manages the printers; 2 and 3 may use the resource of the first one. */
export class SlicingRig {
  readonly slicer: FakeSlicer;
  readonly rig: PrinterRig;
  readonly controller: ReturnType<typeof onPrinter>;
  readonly library: SlicerLibrary;
  /** What the slicer's routes recorded: action, person, printer. */
  readonly audit = { record: jest.fn() };
  printerId = 0;
  private readonly share: SlicingRig | undefined;

  constructor({ share, ...options }: Omit<RigOptions, 'share'> & { share?: SlicingRig } = {}) {
    this.share = share;
    this.slicer = share?.slicer ?? new FakeSlicer();
    this.rig = new PrinterRig({ ...options, share: share?.rig });
    const { store, queries, connections, access, control, files, readiness, slicerSettings } = this.rig;
    const slicerAccess = new SlicerAccess(
      control,
      connections,
      slicerSettings,
      this.rig.slicerProfiles,
      this.rig.slicerClient,
      readiness,
    );
    this.library = new SlicerLibrary(
      this.rig.context,
      store,
      connections,
      access,
      control,
      files,
      readiness,
      slicerAccess,
      this.rig.sliceQueue,
      slicerSettings,
    );
    this.controller = onPrinter(
      new SlicerController(
        this.rig.context,
        store,
        queries,
        slicerAccess,
        this.library,
        this.rig.sliceProjects,
        this.rig.slicePlates,
        readiness,
        this.rig.sliceQueue,
        this.rig.slicing,
        this.rig.slicingData,
        this.audit as never,
      ),
    );
  }

  async start(): Promise<this> {
    await this.rig.start();
    if (this.share) {
      this.printerId = this.share.printerId;
      return this;
    }
    await this.slicer.start();
    this.rig.host.managers.add(1);
    this.rig.host.starters.set(1, new Set([2, 3]));
    this.printerId = (await this.rig.addPrinter()).id;
    await this.rig.slicerSettings.save({ url: this.slicer.url, token: TOKEN });
    await this.setUp(SETUP);
    return this;
  }

  async stop(): Promise<void> {
    await this.rig.stop();
    if (!this.share) await this.slicer.stop();
  }

  async printer(): Promise<PrinterRow> {
    return (await this.rig.store.get(this.printerId)) as PrinterRow;
  }

  async setUp(setup: SlicingSetup) {
    return this.rig.slicerProfiles.save(await this.printer(), { setup });
  }

  createProject(userId = 2, name = 'cube.stl', body: string | Buffer = STL) {
    return this.controller.create(this.printerId, name, request(userId, body));
  }

  async latest(projectId: number, printerId = this.printerId): Promise<SliceJobRow> {
    return (await this.rig.sliceQueue.latest(projectId, printerId)) as SliceJobRow;
  }

  /** The kept result of a file for a printer. */
  async result(projectId: number, printerId = this.printerId): Promise<FileRow> {
    // Null when there is none, which only tests that expect none look for.
    return (await this.rig.store.tables.files.findOne({ where: { projectId, printerId } })) as FileRow;
  }

  async finish(projectId: number, printerId = this.printerId): Promise<SliceJobRow> {
    await this.rig.sliceQueue.tick();
    await until(async () => !['waiting', 'running'].includes((await this.latest(projectId, printerId)).state));
    return this.latest(projectId, printerId);
  }

  async slice(projectId: number, userId = 2): Promise<SliceJobRow> {
    await this.controller.slice(this.printerId, projectId, {}, request(userId));
    return this.finish(projectId);
  }

  /** The last slice as the page of this person sees it. */
  async seen(projectId: number, userId = 2): Promise<JobView | null> {
    let body: unknown;
    await this.controller.job(this.printerId, projectId, request(userId), { json: (value) => (body = value) });
    return body as JobView | null;
  }
}
