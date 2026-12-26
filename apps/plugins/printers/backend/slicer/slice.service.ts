// One slice from the stored project to the stored result: plan, sidecar, checks, figures and preview.
import { Inject, Injectable } from '@nestjs/common';
import type { SliceHeader } from '@attraccess/slicer-contract';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { onBed, overlaps } from '../../shared/slicer/geometry';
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
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot } from '../drivers/contract';
import { readSlicedFile } from '../files/sliced-file';
import { readZipEntries } from '../files/zip';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, SliceProjectRow } from '../storage';
import { SlicerClient, SlicerError } from './client';
import { fingerprint } from './fingerprint';
import { MAX_TRIANGLES, unpackedLimit } from './limits';
import type { SourceMesh } from './mesh/types';
import { planSlice, withOverrides, type Plan } from './plan';
import { SlicerProfiles, type MachineCache } from './profiles.service';
import { SliceProjects } from './projects.service';
import { SlicerSettings } from './settings.service';
import { readToolpath, reduced, serializeToolpath } from './toolpath';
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

/** OrcaSlicer's `return_code`s a person can do something about. */
const RETURN_CODES: Record<number, FailureCode> = {
  [-17]: 'profiles_mismatch',
  [-50]: 'outside_plate',
  [-52]: 'outside_plate',
  [-61]: 'plate_material',
  [-62]: 'mixed_materials',
  [-63]: 'objects_overlap',
  [-64]: 'objects_overlap',
  [-101]: 'objects_overlap',
};

/** Why a slice failed, in words. */
export function failureOf(error: unknown): Localized {
  if (error instanceof PrinterFailure) return failureText(error.code, error.values);
  if (!(error instanceof SlicerError)) return failureText('slicer_failed');
  const { problem, returnCode } = error;
  if (problem === 'timeout') return failureText('slice_timeout');
  if (problem === 'unknown_profile') return failureText('profile_unknown');
  if (problem === 'too_large') return failureText('model_too_large');
  if (problem === 'too_complex') return failureText('model_too_complex');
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
    const row = await this.profiles.of(project.printerId);
    const imported = new Set((await this.profiles.imported()).map((profile) => profile.id));
    const setup = (row?.setup ?? null) as SlicingSetup | null;
    const refs = setup
      ? [setup.machine, ...setup.materials.map((item) => item.profile), ...Object.values(setup.processes)]
      : [];
    // Imported profiles never change; removing one does.
    const removed = refs.flatMap((ref) => (ref.source === 'imported' && !imported.has(ref.id) ? [ref.id] : []));
    return fingerprint(project, { setup, machine: row?.machine ?? null, removed });
  }

  /** The plate and settings of a project as they would be sliced now; refuses what cannot be sliced. */
  async plan(
    printer: PrinterRow,
    project: SliceProjectRow,
  ): Promise<{ plan: Plan; setup: SlicingSetup; machine: MachineCache }> {
    const row = await this.profiles.of(printer.id);
    const setup = row?.setup as SlicingSetup | null | undefined;
    const machine = row?.machine as MachineCache | null | undefined;
    if (!setup || !machine) throw new PrinterFailure('no_profile');
    const objects = project.objects as PlateObject[];
    const meshes = new Map<string, SourceMesh>();
    const known = new Set((project.meshes as MeshInfo[]).map((mesh) => mesh.id));
    for (const object of objects)
      if (known.has(object.meshId) && !meshes.has(object.meshId))
        meshes.set(object.meshId, await this.projects.load(object.meshId));
    const plan = planSlice({
      objects,
      meshes,
      choices: project.choices as SliceChoices,
      setup,
      machine,
      ...slotsOf(this.connections.snapshot(printer.id).materials),
    });
    return { plan, setup, machine };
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
        maxUnpackedBytes: unpackedLimit(limits.maxModelMb),
        maxTriangles: MAX_TRIANGLES,
      },
    };
  }

  /** Slices and stores the result. Nothing stays behind when it fails or `signal` aborts it. */
  async run(projectId: number, signal: AbortSignal): Promise<JobResult> {
    const project = await this.store.tables.sliceProjects.get(projectId);
    const printer = project && (await this.store.get(project.printerId));
    if (!project || !printer) throw new PrinterFailure('project_missing');
    const planned = await this.plan(printer, project);
    const header = await this.header(printer, project, planned);
    await mkdir(this.projects.folder, { recursive: true });
    const artifact = randomUUID();
    const file = this.path(artifact, 'file');
    try {
      const warnings = await this.client.slice(header, planned.plan.plate, file, signal);
      const extension = header.output === '3mf' ? '.gcode.3mf' : '.gcode';
      const gcode = await this.gcodeOf(file, header);
      const { toolpath, tower, wasteShare } = readToolpath(gcode);
      const { plan, machine } = planned;
      if (tower && plan.filaments.length > 1) {
        // The slicer may move the tower: check where it really is.
        if (!onBed(tower, machine.volume) || plan.footprints.some((object) => overlaps(object, tower, -0.1)))
          throw new PrinterFailure('tower_no_room');
      }
      const plate = (await readSlicedFile(file, `sliced${extension}`)).plates[0];
      const grams = plate?.grams ?? null;
      const stats: SliceStats = {
        durationSeconds: plate?.durationSeconds ?? null,
        grams,
        wasteGrams: plan.filaments.length > 1 && grams !== null ? Math.round(grams * wasteShare * 10) / 10 : null,
        layers: toolpath.layers.length || null,
        filaments: plan.filaments.map((filament, index) => ({
          slot: filament.slot,
          type: filament.type,
          color: filament.color,
          grams: plate?.filaments.find((item) => item.index === index)?.grams ?? null,
        })),
      };
      await writeFile(this.path(artifact, 'path'), serializeToolpath(reduced(toolpath, PREVIEW_SEGMENTS)));
      await writeFile(this.path(artifact, 'path-low'), serializeToolpath(reduced(toolpath, PREVIEW_SEGMENTS_LOW)));
      return {
        artifact,
        extension,
        stats,
        notices: [
          ...(plan.colorsReduced ? [NOTICES.colorsReduced] : []),
          ...(plan.colorsDropped ? [NOTICES.colorsDropped] : []),
          ...(plan.colorsMerged ? [NOTICES.colorsMerged] : []),
          ...warningTexts(warnings),
        ],
        slotMapping: plan.filaments.every((filament) => filament.slot !== null)
          ? plan.filaments.map((filament) => filament.slot as number)
          : null,
      };
    } catch (error) {
      await this.removeArtifacts({ artifact } as JobResult);
      throw error;
    }
  }

  private async gcodeOf(file: string, header: SliceHeader): Promise<Buffer> {
    if (header.output === 'gcode') return readFile(file);
    const name = 'Metadata/plate_1.gcode';
    const limit = header.limits.maxUnpackedBytes;
    const entries = await readZipEntries(file, (entry) => entry === name, {
      maxEntryBytes: limit,
      maxTotalBytes: limit,
    });
    const gcode = entries.get(name);
    if (!gcode) throw new PrinterFailure('slicer_failed');
    return gcode;
  }
}
