// One slice from the stored project to the stored result: plan, sidecar, checks, figures and preview.
import { Inject, Injectable } from '@nestjs/common';
import type { SliceHeader } from '@attraccess/slicer-contract';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { onBed, overlaps, type Rect } from '../../shared/slicer/geometry';
import {
  type FilamentSlot,
  type Localized,
  type MeshInfo,
  type PlateObject,
  type SliceChoices,
  type SliceStats,
  type SlicingSetup,
} from '../../shared/slicer/types';
import { failureText, PrinterFailure, type FailureCode } from '../control/failure';
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot, type PrinterSnapshot } from '../drivers/contract';
import { readSlicedFile } from '../files/sliced-file';
import { ZipLimitError } from '../files/zip';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, PrinterSlicingRow, SliceProjectRow } from '../storage';
import { SlicerClient, SlicerError, type SlicerProblem } from './client';
import { fingerprint } from './fingerprint';
import { HeavyLimitError, runHeavy } from './heavy/run';
import type { ToolpathResult } from './heavy/tasks';
import { MAX_PLATE_BYTES, MAX_RESULT_BYTES, MAX_TRIANGLES } from './limits';
import { planSlice, withOverrides, type Plan } from './plan';
import { SlicerProfiles, type MachineCache } from './profiles.service';
import { SliceProjects } from './projects.service';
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
  /** By user id: the files of others who saved this result. The project owner's file is on the job. */
  copies?: Record<string, number>;
}

export const ARTIFACTS = ['file', 'path', 'path-low'] as const;
export type Artifact = (typeof ARTIFACTS)[number];

const PREVIEW_SEGMENTS = 700_000;
const PREVIEW_SEGMENTS_LOW = 150_000;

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

/** The loaded slots as the planner needs them: the changer's, and without one the spool. */
export function slotsOf(materials: readonly MaterialSlot[]): { slots: FilamentSlot[]; spool: FilamentSlot | null } {
  const loaded = materials
    .filter((item) => item.loaded)
    .map(({ slot, name, type, color }) => ({ slot, name, type, color }));
  if (materials.some((item) => item.slot !== EXTERNAL_SPOOL_SLOT)) return { slots: loaded, spool: null };
  return { slots: [], spool: loaded[0] ?? null };
}

/**
 * Whether a printer that prints several materials names none: its changer is empty, or it was not heard since the
 * server started. Only Bambu Lab printers tell what they have loaded.
 */
export function namesNoMaterials(printer: Pick<PrinterRow, 'driver'>, snapshot: PrinterSnapshot): boolean {
  if (printer.driver !== 'bambu' || snapshot.materials.some((item) => item.loaded)) return false;
  return snapshot.materials.length === 0
    ? !snapshot.online
    : snapshot.materials.some((item) => item.slot !== EXTERNAL_SPOOL_SLOT);
}

/** A slice that was checked and is ready to be sent. */
export interface PreparedSlice {
  /** Stands for what it is made from, see `inputOf`. */
  input: string;
  project: SliceProjectRow;
  plan: Plan;
  machine: MachineCache;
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
    @Inject(SlicerProfiles) private readonly profiles: SlicerProfiles,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(SlicerClient) private readonly client: SlicerClient,
  ) {}

  path(artifact: string, kind: Artifact): string {
    return join(this.projects.folder, `${artifact}.${kind}`);
  }

  async removeArtifacts(result: JobResult | null): Promise<void> {
    if (!result) return;
    await Promise.all(ARTIFACTS.map((kind) => rm(this.path(result.artifact, kind), { force: true })));
  }

  /** Stands for all a slice of this project is made from: the plate, the choices and the printer's setup. */
  async inputOf(project: SliceProjectRow): Promise<string> {
    return this.inputWith(project, await this.profiles.of(project.printerId));
  }

  private async inputWith(project: SliceProjectRow, row: PrinterSlicingRow | null): Promise<string> {
    const setup = (row?.setup ?? null) as SlicingSetup | null;
    const refs = setup
      ? [setup.machine, ...setup.materials.map((item) => item.profile), ...Object.values(setup.processes)]
      : [];
    // Imported profiles never change; removing one does.
    const used = refs.flatMap((ref) => (ref.source === 'imported' ? [ref.id] : []));
    const existing = await this.profiles.existing(used);
    return fingerprint(project, {
      setup,
      machine: row?.machine ?? null,
      removed: used.filter((id) => !existing.has(id)),
    });
  }

  /** The plate and settings of a project as they would be sliced now; refuses what cannot be sliced. */
  async plan(printer: PrinterRow, project: SliceProjectRow): Promise<void> {
    await this.planWith(printer, project, await this.profiles.of(printer.id));
  }

  private async planWith(printer: PrinterRow, project: SliceProjectRow, row: PrinterSlicingRow | null) {
    const setup = row?.setup as SlicingSetup | null | undefined;
    const machine = row?.machine as MachineCache | null | undefined;
    if (!setup || !machine) throw new PrinterFailure('no_profile');
    const meshes = new Map((project.meshes as MeshInfo[]).map((mesh) => [mesh.id, mesh]));
    const objects = project.objects as PlateObject[];
    if (!objects.every((object) => meshes.has(object.meshId))) throw new PrinterFailure('invalid_project');
    const snapshot = this.connections.snapshot(printer.id);
    const plan = planSlice({
      objects,
      meshes,
      extents: await this.projects.extents(objects),
      choices: project.choices as SliceChoices,
      setup,
      machine,
      ...slotsOf(snapshot.materials),
    });
    return { plan, setup, machine, noMaterials: namesNoMaterials(printer, snapshot) };
  }

  private async header(
    printer: PrinterRow,
    project: SliceProjectRow,
    { plan, setup }: { plan: Plan; setup: SlicingSetup },
  ): Promise<SliceHeader> {
    const limits = await this.settings.limits();
    const choices = project.choices as SliceChoices;
    const filaments = [];
    for (const [index, filament] of plan.filaments.entries()) {
      const material = setup.materials.find((item) => item.name === filament.material);
      if (!material) throw new PrinterFailure('profile_unknown');
      const selection = await this.profiles.selection('filament', material.profile);
      filaments.push(withOverrides(selection, plan.filamentOverrides[index]));
    }
    return {
      machine: await this.profiles.selection('machine', setup.machine),
      process: withOverrides(
        await this.profiles.selection('process', setup.processes[choices.quality]),
        plan.processOverrides,
      ),
      filaments,
      // Bambu printers start a sliced 3MF; everything else takes plain G-code.
      output: printer.driver === 'bambu' ? '3mf' : 'gcode',
      limits: {
        timeoutSeconds: limits.timeoutMinutes * 60,
        maxUnpackedBytes: MAX_PLATE_BYTES,
        maxTriangles: MAX_TRIANGLES,
      },
    };
  }

  /** The project as it is stored now, checked and ready to be sent. */
  async prepare(projectId: number): Promise<PreparedSlice> {
    const project = await this.store.tables.sliceProjects.get(projectId);
    const printer = project && (await this.store.get(project.printerId));
    if (!project || !printer) throw new PrinterFailure('project_missing');
    const row = await this.profiles.of(printer.id);
    const { plan, setup, machine, noMaterials } = await this.planWith(printer, project, row);
    return {
      input: await this.inputWith(project, row),
      project,
      plan,
      machine,
      header: await this.header(printer, project, { plan, setup }),
      noMaterials,
    };
  }

  /** Slices and stores the result. Nothing stays behind when it fails or `signal` aborts it. */
  async run(prepared: PreparedSlice, signal: AbortSignal): Promise<JobResult> {
    const { plan, machine, header } = prepared;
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
      if (read.tower && plan.filaments.length > 1 && !isClear(read.tower, plan, machine))
        throw new PrinterFailure('tower_no_room');
      return {
        artifact,
        extension,
        stats: await this.statsOf(file, extension, plan, read),
        notices: noticesOf(prepared, warnings),
        slotMapping: plan.filaments.every((filament) => filament.slot !== null)
          ? plan.filaments.map((filament) => filament.slot as number)
          : null,
      };
    } catch (error) {
      await this.removeArtifacts({ artifact } as JobResult);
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

  private async statsOf(file: string, extension: string, plan: Plan, read: ToolpathResult): Promise<SliceStats> {
    const plate = (await readSlicedFile(file, `sliced${extension}`)).plates[0];
    const grams = plate?.grams ?? null;
    return {
      durationSeconds: plate?.durationSeconds ?? null,
      grams,
      wasteGrams: plan.filaments.length > 1 && grams !== null ? Math.round(grams * read.wasteShare * 10) / 10 : null,
      layers: read.layers || null,
      filaments: plan.filaments.map(({ slot, type, color, material }, index) => ({
        slot,
        type,
        color,
        grams: plate?.filaments.find((item) => item.index === index)?.grams ?? null,
        material,
      })),
    };
  }
}

const isClear = (tower: Rect, plan: Plan, machine: MachineCache): boolean =>
  onBed(tower, machine.volume) && !plan.footprints.some((object) => overlaps(object, tower, -0.1));

function noticesOf({ plan, noMaterials }: PreparedSlice, warnings: readonly string[]): Localized[] {
  const reduced = noMaterials ? NOTICES.colorsUnloaded : NOTICES.colorsReduced;
  return [
    ...(plan.colorsReduced ? [reduced] : []),
    ...(plan.colorsDropped ? [NOTICES.colorsDropped] : []),
    ...(plan.colorsMerged ? [NOTICES.colorsMerged] : []),
    ...warningTexts(warnings),
  ];
}
