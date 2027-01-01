// One slice from the stored project to the stored result: plan, sidecar, checks, figures and preview.
import { Inject, Injectable } from '@nestjs/common';
import type { SliceHeader } from '@attraccess/slicer-contract';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { onBed, overlaps, type Rect } from '../../shared/slicer/geometry';
import {
  profileKey,
  type BuildVolume,
  type FilamentSlot,
  type Localized,
  type MeshInfo,
  type ProfileRef,
  type SliceStats,
} from '../../shared/slicer/types';
import { applicableOptions } from '../../shared/slicer/options';
import { processKeyOf } from '../../shared/slicer/materials';
import { failureText, PrinterFailure, type FailureCode } from '../control/failure';
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot, type PrinterSnapshot } from '../drivers/contract';
import { readSlicedFile } from '../files/sliced-file';
import { ZipLimitError } from '../files/zip';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, SliceJobRow, SliceProjectRow } from '../storage';
import { SlicerClient, SlicerError, type SlicerProblem } from './client';
import { HeavyLimitError, runHeavy } from './heavy/run';
import type { ToolpathResult } from './heavy/tasks';
import { MAX_PLATE_BYTES, MAX_RESULT_BYTES, MAX_TRIANGLES } from './limits';
import { planSlice, withOverrides, type Plan } from './plan';
import { SlicePlates, type PlateView } from './plate.service';
import { inputOf, printerChoicesOf } from './plates';
import type { ListedProcess } from './offered';
import { SlicerProfiles, type NozzleOffer } from './profiles.service';
import { SliceProjects } from './projects.service';
import { FileReadiness, limitsOn, outputOf, type Made } from './readiness.service';
import { SlicerSettings } from './settings.service';
import { warningTexts } from './warnings';

/** What a finished job keeps; its files are named after `artifact`. */
export interface JobResult {
  artifact: string;
  extension: '.gcode.3mf' | '.gcode';
  stats: SliceStats;
  notices: Localized[];
  /** Printer slot per filament, or null when there is no changer. */
  slotMapping: number[] | null;
  made: Made;
}

export const ARTIFACTS = ['file', 'path', 'path-low'] as const;
export type Artifact = (typeof ARTIFACTS)[number];

const PREVIEW_SEGMENTS = 500_000;
const PREVIEW_SEGMENTS_LOW = 120_000;

const NOTICES = {
  colorsUnloaded: {
    en: 'The printer names no loaded materials: the model prints in one colour. Load them or switch the printer on, then slice again to keep the colours.',
    de: 'Der Drucker nennt keine geladenen Materialien: Das Modell wird einfarbig gedruckt. Laden Sie sie oder schalten Sie den Drucker ein und slicen Sie erneut, um die Farben zu behalten.',
  },
  colorsReduced: {
    en: 'This printer prints one material at a time: the model prints in one colour.',
    de: 'Dieser Drucker druckt nur ein Material: Das Modell wird einfarbig gedruckt.',
  },
  colorsDropped: {
    en: 'Some colours of the file could not be taken over.',
    de: 'Einige Farben der Datei konnten nicht übernommen werden.',
  },
  colorsMerged: {
    en: 'Different colours of the file print in the same colour.',
    de: 'Verschiedene Farben der Datei werden in derselben Farbe gedruckt.',
  },
} satisfies Record<string, Localized>;

/**
 * The loaded slots as the planner needs them: the changer's, and without one the spool. Printers of other brands
 * with a changer are sliced for in one material, whatever their slots hold.
 */
export function slotsOf(
  printer: Pick<PrinterRow, 'driver'>,
  materials: readonly MaterialSlot[],
): { slots: FilamentSlot[]; spool: FilamentSlot | null } {
  const loaded = materials
    .filter((item) => item.loaded)
    .map(({ slot, name, type, color, filamentId = null }) => ({ slot, name, type, color, filamentId }));
  if (materials.some((item) => item.slot !== EXTERNAL_SPOOL_SLOT))
    return { slots: printer.driver === 'bambu' ? loaded : [], spool: null };
  return { slots: [], spool: loaded[0] ?? null };
}

/**
 * Whether a printer that prints several materials names none: its changer is empty, or it was not heard since the
 * server started. Only Bambu Lab printers are sliced for in the materials they have loaded.
 */
export function namesNoMaterials(printer: Pick<PrinterRow, 'driver'>, snapshot: PrinterSnapshot): boolean {
  if (printer.driver !== 'bambu' || snapshot.materials.some((item) => item.loaded)) return false;
  return snapshot.materials.length === 0
    ? !snapshot.online
    : snapshot.materials.some((item) => item.slot !== EXTERNAL_SPOOL_SLOT);
}

/** A slice that was checked and is ready to be sent. */
export interface PreparedSlice {
  /** Stand for what it is made from: the plate, see `inputOf`, and the printer's setup. */
  input: string;
  setup: string;
  project: SliceProjectRow;
  printer: PrinterRow;
  plan: Plan;
  offer: NozzleOffer;
  process: ListedProcess;
  made: Made;
  header: SliceHeader;
  noMaterials: boolean;
}

/** OrcaSlicer could not slice the model, and says so with the names of its objects. */
export const SLICING_ERROR = -100;

/** OrcaSlicer's `return_code`s a person can do something about. */
const RETURN_CODES: Record<number, FailureCode> = {
  [-14]: 'slicer_memory',
  [-17]: 'profiles_mismatch',
  [-50]: 'outside_plate',
  [-52]: 'outside_plate',
  [-61]: 'plate_material',
  [-62]: 'mixed_materials',
  [-63]: 'objects_overlap',
  [-64]: 'objects_overlap',
  [SLICING_ERROR]: 'model_unsliceable',
  [-101]: 'objects_overlap',
};

const PROBLEMS: Partial<Record<SlicerProblem, FailureCode>> = {
  timeout: 'slice_timeout',
  unknown_profile: 'profile_unknown',
  too_large: 'model_too_large',
  too_complex: 'model_too_complex',
  result_too_large: 'result_too_large',
};

/** Why a slice failed, in words. */
export function failureOf(error: unknown): Localized {
  if (error instanceof PrinterFailure) return failureText(error.code, error.values);
  if (!(error instanceof SlicerError)) return failureText('slicer_failed');
  const { problem, returnCode } = error;
  const known = PROBLEMS[problem];
  if (known) return failureText(known);
  if (problem === 'slicer_failed') return failureText(RETURN_CODES[returnCode ?? 0] ?? 'slicer_failed');
  if (problem === 'unreachable') return failureText(error.neverReached ? 'slicer_unavailable' : 'slice_interrupted');
  return failureText('slicer_unavailable');
}

@Injectable()
export class Slicing {
  constructor(
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(SliceProjects) private readonly projects: SliceProjects,
    @Inject(SlicePlates) private readonly plates: SlicePlates,
    @Inject(FileReadiness) private readonly readiness: FileReadiness,
    @Inject(SlicerProfiles) private readonly profiles: SlicerProfiles,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(SlicerClient) private readonly client: SlicerClient,
  ) {}

  path(artifact: string, kind: Artifact): string {
    return join(this.projects.folder, `${artifact}.${kind}`);
  }

  async removeArtifacts(result: Pick<JobResult, 'artifact'> | null, kinds: readonly Artifact[] = ARTIFACTS) {
    if (!result) return;
    await Promise.all(kinds.map((kind) => rm(this.path(result.artifact, kind), { force: true })));
  }

  /** The plate and settings as they would be sliced now; refuses what cannot be sliced. */
  async plan(printer: PrinterRow, project: SliceProjectRow, view: PlateView, mayUseAdvanced: boolean) {
    const { setup, machine, hashes, profileMissing } = await this.readiness.setupOf(printer);
    if (!setup || !machine) throw new PrinterFailure(profileMissing ? 'profile_unknown' : 'no_profile');
    const meshes = new Map((project.meshes as MeshInfo[]).map((mesh) => [mesh.id, mesh]));
    if (!view.objects.every((object) => meshes.has(object.meshId))) throw new PrinterFailure('invalid_project');
    const snapshot = this.connections.snapshot(printer.id);
    const nozzle = view.choices.nozzle ?? setup.nozzle;
    if (!hashes[nozzle]) throw new PrinterFailure('nozzle_gone');
    const plate = view.choices.plate ?? setup.plate;
    if (!setup.plates.includes(plate)) throw new PrinterFailure('plate_gone');
    const offer = await this.profiles.offer(setup, machine, nozzle);
    // What this printer cannot use, or this person not here, is left out; it stays stored for other printers.
    const { applied } = applicableOptions(view.choices.advanced, offer.cache.limits, mayUseAdvanced);
    const choices = { ...view.choices, advanced: applied, process: mayUseAdvanced ? view.choices.process : null };
    const processKey = processKeyOf(choices, offer.qualities);
    const process = offer.processes.find(({ key }) => key === processKey);
    if (!process) throw new PrinterFailure(choices.process ? 'process_gone' : 'profile_unknown');
    const plan = planSlice({
      objects: view.objects,
      meshes,
      extents: await this.plates.extents(view.objects),
      choices,
      offer,
      plate,
      process,
      ...slotsOf(printer, snapshot.materials),
    });
    const made: Made = {
      nozzle,
      plate,
      process: process.key,
      quality: choices.process ? null : choices.quality,
      filaments: plan.filaments.map(({ profile }) => profile.key),
    };
    return { plan, offer, process, made, setup: hashes[nozzle], noMaterials: namesNoMaterials(printer, snapshot) };
  }

  private async header(
    printer: PrinterRow,
    { plan, process, nozzle }: { plan: Plan; process: ListedProcess; nozzle: ProfileRef },
  ): Promise<SliceHeader> {
    const limits = await this.settings.limits();
    const filaments = [];
    for (const [index, { profile }] of plan.filaments.entries())
      filaments.push(
        withOverrides(await this.profiles.selection('filament', profile.ref), plan.filamentOverrides[index]),
      );
    return {
      machine: await this.profiles.selection('machine', nozzle),
      process: withOverrides(await this.profiles.selection('process', process.ref), plan.processOverrides),
      filaments,
      output: outputOf(printer),
      limits: {
        timeoutSeconds: limits.timeoutMinutes * 60,
        maxUnpackedBytes: MAX_PLATE_BYTES,
        maxTriangles: MAX_TRIANGLES,
      },
    };
  }

  /** The file as it is stored for the job's printer now, checked and ready to be sent. */
  async prepare(job: Pick<SliceJobRow, 'projectId' | 'printerId' | 'advanced'>): Promise<PreparedSlice> {
    const project = await this.store.tables.sliceProjects.get(job.projectId);
    const printer = project && (await this.store.get(job.printerId));
    if (!project || !printer) throw new PrinterFailure('project_missing');
    const known = await this.readiness.setupOf(printer);
    if (!known.setup || !known.machine)
      throw new PrinterFailure(known.profileMissing ? 'profile_unknown' : 'no_profile');
    const plates = await this.plates.of(project.id);
    const view = await this.plates.view(project, printer, known.machine[known.setup.nozzle].volume, undefined, plates);
    const planned = await this.plan(printer, project, view, job.advanced);
    const nozzle = known.setup.nozzles.find(({ machine }) => profileKey(machine) === planned.made.nozzle);
    if (!nozzle) throw new PrinterFailure('nozzle_gone');
    const plate = plates.find((item) => item.printerId === printer.id);
    return {
      ...planned,
      input: inputOf(project, plate, limitsOn(known, printerChoicesOf(plate).nozzle)),
      project,
      printer,
      header: await this.header(printer, { ...planned, nozzle: nozzle.machine }),
    };
  }

  /** Slices and stores the result. Nothing stays behind when it fails or `signal` aborts it. */
  async run(prepared: PreparedSlice, signal: AbortSignal): Promise<JobResult> {
    const { plan, offer, header, made } = prepared;
    await mkdir(this.projects.folder, { recursive: true });
    const artifact = randomUUID();
    const file = this.path(artifact, 'file');
    try {
      const plate = await this.projects.heavy('plate', { folder: this.projects.folder, entries: plan.entries }, signal);
      const warnings = await this.client.slice(
        header,
        Buffer.from(plate.buffer, plate.byteOffset, plate.byteLength),
        file,
        signal,
      );
      const extension = header.output === '3mf' ? '.gcode.3mf' : '.gcode';
      const read = await this.readResult(artifact, header, signal);
      // The slicer may move the tower: check where it really is.
      if (read.tower && plan.filaments.length > 1 && !isClear(read.tower, plan, offer.cache.volume))
        throw new PrinterFailure('tower_no_room');
      return {
        artifact,
        extension,
        stats: await this.statsOf(file, extension, prepared, read),
        notices: noticesOf(prepared, warnings),
        slotMapping: plan.filaments.every((filament) => filament.slot !== null)
          ? plan.filaments.map((filament) => filament.slot as number)
          : null,
        made,
      };
    } catch (error) {
      await this.removeArtifacts({ artifact });
      throw error;
    }
  }

  private async readResult(artifact: string, header: SliceHeader, signal: AbortSignal): Promise<ToolpathResult> {
    const input = {
      file: this.path(artifact, 'file'),
      zipped: header.output === '3mf',
      maxBytes: MAX_RESULT_BYTES,
      previews: [
        { path: this.path(artifact, 'path'), maxSegments: PREVIEW_SEGMENTS },
        { path: this.path(artifact, 'path-low'), maxSegments: PREVIEW_SEGMENTS_LOW },
      ],
    };
    return runHeavy('toolpath', input, signal).catch((error: unknown) => {
      if (error instanceof ZipLimitError || error instanceof HeavyLimitError)
        throw new PrinterFailure('result_too_large');
      throw error;
    });
  }

  private async statsOf(
    file: string,
    extension: string,
    { plan, offer, process, made }: PreparedSlice,
    read: ToolpathResult,
  ): Promise<SliceStats> {
    const plate = (await readSlicedFile(file, `sliced${extension}`)).plates[0];
    const grams = plate?.grams ?? null;
    return {
      nozzle: offer.cache.diameter,
      plate: made.plate,
      process: process.name,
      durationSeconds: plate?.durationSeconds ?? null,
      grams,
      wasteGrams: plan.filaments.length > 1 && grams !== null ? Math.round(grams * read.wasteShare * 10) / 10 : null,
      layers: read.layers || null,
      filaments: plan.filaments.map(({ slot, type, color, profile }, index) => ({
        slot,
        type,
        color,
        grams: plate?.filaments.find((item) => item.index === index)?.grams ?? null,
        material: profile.name,
      })),
    };
  }
}

const isClear = (tower: Rect, plan: Plan, volume: BuildVolume): boolean =>
  onBed(tower, volume) && !plan.footprints.some((object) => overlaps(object, tower, -0.1));

function noticesOf({ plan, noMaterials }: PreparedSlice, warnings: readonly string[]): Localized[] {
  const reduced = noMaterials ? NOTICES.colorsUnloaded : NOTICES.colorsReduced;
  return [
    ...(plan.colorsReduced ? [reduced] : []),
    ...(plan.colorsDropped ? [NOTICES.colorsDropped] : []),
    ...(plan.colorsMerged ? [NOTICES.colorsMerged] : []),
    ...warningTexts(warnings),
  ];
}
