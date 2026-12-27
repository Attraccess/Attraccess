// A file on one printer: where its objects stand there and what is chosen for it. A file that was never set up for a
// printer takes the places of the printer it was used on before, or is arranged anew.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { around, freeSpots, onBed, placesOnBed } from '../../shared/slicer/geometry';
import { printerContent, splitChoices, spotOf } from '../../shared/slicer/revision';
import type {
  BuildVolume,
  CommonObject,
  MeshInfo,
  PlateObject,
  PlateSpot,
  SliceChoices,
  Vec3,
  WriteIds,
} from '../../shared/slicer/types';
import { PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterStore } from '../printers/store';
import type { SlicePlateRow, SliceProjectRow } from '../storage';
import { joinChoices, placed, spotsOf, type Spots } from './plates';
import { SliceProjects } from './projects.service';

/** Extents kept to be used again; one is three numbers. */
const MAX_MEASURED = 2000;

const measureKey = ({ meshId, rotation, scale }: CommonObject) => JSON.stringify([meshId, rotation, scale]);

export interface PlateView {
  objects: PlateObject[];
  choices: SliceChoices;
  /** Nothing is stored for this printer yet. */
  isNew: boolean;
  writes: WriteIds;
}

@Injectable()
export class SlicePlates {
  /** A mesh never changes, so each turn and scale of it is measured once. */
  private readonly measured = new Map<string, Vec3>();

  constructor(
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(SliceProjects) private readonly projects: SliceProjects,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  private get plates() {
    return this.store.tables.slicePlates;
  }

  of(projectId: number, scope?: PluginTransactionScope): Promise<SlicePlateRow[]> {
    return this.plates.find({ where: { projectId }, orderBy: [{ field: 'usedAt', direction: 'desc' }] }, { scope });
  }

  /** The extents of objects along x, y and z as they stand. */
  async extents(objects: readonly CommonObject[]): Promise<Vec3[]> {
    const known = new Map(this.measured);
    const missing = new Map(
      objects.flatMap((object) => (known.has(measureKey(object)) ? [] : [[measureKey(object), object] as const])),
    );
    if (missing.size > 0) {
      const items = [...missing.values()].map(({ meshId, rotation, scale }) => ({ meshId, rotation, scale }));
      const found = await this.projects.heavy('extents', { folder: this.projects.folder, items });
      [...missing.keys()].forEach((key, index) => {
        known.set(key, found[index]);
        this.measured.set(key, found[index]);
      });
      for (const key of [...this.measured.keys()].slice(0, Math.max(0, this.measured.size - MAX_MEASURED)))
        this.measured.delete(key);
    }
    return objects.map((object) => known.get(measureKey(object)) as Vec3);
  }

  /**
   * The places of all objects on this printer. `plates` are all of the file, the last used first. An object without a
   * place gets a free one; a printer without a plate takes over the places of the last used one when all fit there.
   */
  private async spots(
    project: SliceProjectRow,
    printerId: number,
    plates: readonly SlicePlateRow[],
    volume: BuildVolume,
  ): Promise<Spots> {
    const objects = project.objects as CommonObject[];
    const own = plates.find((plate) => plate.printerId === printerId);
    const stored = spotsOf(own ?? plates[0]);
    if (own && objects.every((object) => stored[object.id])) return stored;
    const extents = await this.extents(objects);
    const sizes = extents.map(([width, depth]): [number, number] => [width, depth]);
    const rectAt = (index: number, x: number, y: number) => around([x, y], sizes[index]);
    const spots: Spots = {};
    const paint = (meshId: string) =>
      (project.meshes as MeshInfo[]).find((mesh) => mesh.id === meshId)?.paintColors.length ?? 0;
    const fresh = (object: CommonObject, [x, y]: [number, number]): PlateSpot => ({
      x,
      y,
      slot: null,
      paintSlots: Array<null>(paint(object.meshId)).fill(null),
    });
    if (!own) {
      const fits = objects.every((object, index) => {
        const spot = stored[object.id];
        return !!spot && onBed(rectAt(index, spot.x, spot.y), volume);
      });
      // Slots are matched anew to what this printer has loaded.
      const places: [number, number][] = fits
        ? objects.map((object) => [stored[object.id].x, stored[object.id].y])
        : placesOnBed(sizes, volume);
      objects.forEach((object, index) => (spots[object.id] = fresh(object, places[index])));
      return spots;
    }
    const occupied = objects.flatMap((object, index) =>
      stored[object.id] ? [rectAt(index, stored[object.id].x, stored[object.id].y)] : [],
    );
    const missing = objects.flatMap((object, index) => (stored[object.id] ? [] : [{ object, index }]));
    const places = freeSpots(
      missing.map(({ index }) => sizes[index]),
      volume,
      occupied,
    );
    missing.forEach(({ object }, index) => (spots[object.id] = fresh(object, places[index])));
    for (const object of objects) if (stored[object.id]) spots[object.id] = stored[object.id];
    return spots;
  }

  async view(
    project: SliceProjectRow,
    printerId: number,
    volume: BuildVolume,
    scope?: PluginTransactionScope,
    known?: readonly SlicePlateRow[],
  ): Promise<PlateView> {
    const plates = known ?? (await this.of(project.id, scope));
    const own = plates.find((plate) => plate.printerId === printerId);
    const spots = await this.spots(project, printerId, plates, volume);
    const objects = placed(
      project.objects as CommonObject[],
      spots,
      () => [0, 0],
      () => 0,
    );
    const writes = { common: project.writeId ?? null, printer: own?.writeId ?? null };
    return { objects, choices: joinChoices(project, own), isNew: !own, writes };
  }

  /**
   * Stores what the printer keeps of its own; what is not given stays as it is in `current`. `write`: the client's
   * write, which is remembered when it changes something here, or with `differs` when another one of the client's on
   * its way would.
   */
  async save(
    scope: PluginTransactionScope,
    projectId: number,
    printerId: number,
    current: PlateView,
    objects: PlateObject[] | null,
    choices: SliceChoices | null,
    write?: { id: string; differs?: boolean },
  ): Promise<void> {
    const { material, printer } = splitChoices(choices ?? current.choices);
    const isMarked =
      !!write?.differs ||
      current.isNew ||
      printerContent(objects ?? current.objects, choices ?? current.choices) !==
        printerContent(current.objects, current.choices);
    await this.plates.upsert(
      {
        projectId,
        printerId,
        spots: Object.fromEntries((objects ?? current.objects).map((object) => [object.id, spotOf(object)])),
        material,
        advanced: printer,
        writeId: write && isMarked ? write.id : current.writes.printer,
        usedAt: this.clock(),
      },
      { conflictOn: ['projectId', 'printerId'], scope },
    );
  }
}
