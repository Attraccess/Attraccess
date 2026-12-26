// The slicer page's routes over the real services, with a sidecar that answers without OrcaSlicer.
import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Readable } from 'node:stream';
import type { JobView, SlicingSetup } from '../../shared/slicer/types';
import { SlicerController } from '../api/slicer.controller';
import { SlicerAccess } from '../slicer/access.service';
import type { PrinterRow, SliceJobRow } from '../storage';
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
  machine: builtin('machine'),
  plateType: 'Textured PEI Plate',
  materials: [{ name: 'PLA', profile: builtin('pla') }],
  processes: { fine: builtin('fine'), standard: builtin('standard'), fast: builtin('fast') },
};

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

/** User 1 manages the printers; 2 and 3 may use the resource of the first one. */
export class SlicingRig {
  readonly slicer: FakeSlicer;
  readonly rig: PrinterRig;
  readonly controller: SlicerController;
  printerId = 0;
  private readonly share: SlicingRig | undefined;

  constructor({ share, ...options }: Omit<RigOptions, 'share'> & { share?: SlicingRig } = {}) {
    this.share = share;
    this.slicer = share?.slicer ?? new FakeSlicer();
    this.rig = new PrinterRig({ ...options, share: share?.rig });
    const { queries, slicing, files, control, connections, slicerSettings, slicerProfiles, slicerClient } = this.rig;
    this.controller = new SlicerController(
      queries,
      new SlicerAccess(control, connections, slicerSettings, slicerProfiles, slicerClient),
      this.rig.sliceProjects,
      this.rig.sliceQueue,
      slicing,
      this.rig.slicingData,
      files,
      { record: jest.fn() } as never,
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

  async latest(projectId: number): Promise<SliceJobRow> {
    return (await this.rig.sliceQueue.latest(projectId)) as SliceJobRow;
  }

  async finish(projectId: number): Promise<SliceJobRow> {
    await this.rig.sliceQueue.tick();
    await until(async () => !['waiting', 'running'].includes((await this.latest(projectId)).state));
    return this.latest(projectId);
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
