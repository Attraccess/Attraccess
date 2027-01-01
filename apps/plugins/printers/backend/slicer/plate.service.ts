// A file on one printer: where its objects stand there and what is chosen for it. A file that was never set up for a
// printer takes the places of the printer it was used on before, or is arranged anew.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { around, freeSpots, onBed, placesOnBed } from '../../shared/slicer/geometry';
import { printerContent, splitChoices, spotOf } from '../../shared/slicer/revision';
import {
  SINGLE_MATERIAL,
  type BuildVolume,
  type CommonObject,
  type MeshInfo,
  type PlateObject,
  type PlateSpot,
  type SliceChoices,
  type Vec3,
  type WriteIds,
} from '../../shared/slicer/types';
import { PRINTERS_CLOCK, type Clock } from '../constants';
import { suggestedMapping } from '../control/materials';
import { platesOf } from '../files/plates-of';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { FileRow, PrinterRow, SlicePlateRow, SliceProjectRow } from '../storage';
import { joinChoices, placed, printerChoicesOf, spotsOf, type Spots } from './plates';
import { SliceProjects } from './projects.service';
import { FileReadiness, Lookup } from './readiness.service';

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
    @Inject(FileReadiness) private readonly readiness: FileReadiness,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  private get plates() {
    return this.store.tables.slicePlates;
  }

  of(projectId: number, scope?: PluginTransactionScope): Promise<SlicePlateRow[]> {
    return this.plates.find({ where: { projectId }, orderBy: [{ field: 'usedAt', direction: 'desc' }] }, { scope });
  }

  /** The person has the file open on this printer: its places are the ones another printer takes over. */
  async touch(projectId: number, printerId: number): Promise<void> {
    await this.plates.update({ projectId, printerId }, { usedAt: this.clock() });
  }

  /**
   * What an identical printer keeps of the file, while its result counts for this one: the file then stands here as that
   * result was made, or the page would offer to print something else than it shows.
   */
  private async borrowed(
    project: SliceProjectRow,
    printer: PrinterRow,
    plates: readonly SlicePlateRow[],
    scope?: PluginTransactionScope,
  ): Promise<SlicePlateRow | null> {
    const file = await this.readiness.servedFor(project.id, printer, new Lookup(scope));
    const plate = file && plates.find((item) => item.printerId === file.printerId);
    if (!plate) return null;
    const slotOf = this.slotsFor(printer, file);
    const choices = printerChoicesOf(plate);
    const filaments = Object.entries(choices.filaments).flatMap(([place, key]): [string, string][] => {
      if (place === SINGLE_MATERIAL) return [[place, key]];
      const slot = slotOf(Number(place));
      return slot === null ? [] : [[String(slot), key]];
    });
    return {
      ...plate,
      choices: { ...choices, filaments: Object.fromEntries(filaments) },
      spots: Object.fromEntries(
        Object.entries(spotsOf(plate)).map(([id, spot]) => [
          id,
          { ...spot, slot: slotOf(spot.slot), paintSlots: spot.paintSlots.map(slotOf) },
        ]),
      ),
    };
  }

  /** The slot of this printer that holds what the result prints from a slot of its own; null: it is matched anew. */
  private slotsFor(printer: PrinterRow, file: FileRow): (slot: number | null) => number | null {
    const made = (file.slotMapping ?? []) as number[];
    const { materials } = this.connections.snapshot(printer.id);
    const here = suggestedMapping(made, platesOf(file)[0]?.filaments ?? [], materials) ?? [];
    return (slot) => {
      const found = slot === null ? undefined : here[made.indexOf(slot)];
      // Negative: the result does not print with it.
      return found === undefined || found < 0 ? null : found;
    };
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
    printer: PrinterRow,
    volume: BuildVolume,
    scope?: PluginTransactionScope,
    known?: readonly SlicePlateRow[],
  ): Promise<PlateView> {
    const plates = known ?? (await this.of(project.id, scope));
    const own = plates.find((plate) => plate.printerId === printer.id);
    const source = own ?? (await this.borrowed(project, printer, plates, scope));
    const spots = source && !own ? spotsOf(source) : await this.spots(project, printer.id, plates, volume);
    const objects = placed(
      project.objects as CommonObject[],
      spots,
      () => [0, 0],
      () => 0,
    );
    const writes = { common: project.writeId ?? null, printer: own?.writeId ?? null };
    return { objects, choices: joinChoices(project, source), isNew: !own, writes };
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
    const { own, printer } = splitChoices(choices ?? current.choices);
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
        choices: own,
        advanced: printer,
        writeId: write && isMarked ? write.id : current.writes.printer,
        usedAt: this.clock(),
      },
      { conflictOn: ['projectId', 'printerId'], scope },
    );
  }
}
