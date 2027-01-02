// What the slicer pages and the API exchange.
import type { OfferedFilament } from './materials';
import type { PlateType, PrinterLimits } from './options';

export type Vec3 = [number, number, number];
/** x, y, z, w */
export type Quat = [number, number, number, number];

/** Where one object stands: `x`/`y` are the centre of its footprint on the bed; it always rests on the plate. */
export interface Placement {
  x: number;
  y: number;
  rotation: Quat;
  scale: Vec3;
}

export interface PlateObject extends Placement {
  id: string;
  /** The uploaded mesh; copies share it. */
  meshId: string;
  name: string;
  /** Printer slot of the object's own colour; null: chosen automatically. */
  slot: number | null;
  /** Printer slot per painted colour of the mesh. */
  paintSlots: (number | null)[];
}

export interface MeshInfo {
  id: string;
  name: string;
  triangles: number;
  /** Extent along x, y, z as uploaded, in mm. */
  size: Vec3;
  /** The object's own colour in the file, `#rrggbb`. */
  color: string | null;
  /** Colours painted onto it, or of its parts. */
  paintColors: string[];
  /** The file had colours that could not be taken over. */
  colorsDropped: boolean;
  /** Size of the stored model, counted against what a person may keep. */
  bytes?: number;
}

export const QUALITIES = ['fine', 'standard', 'fast'] as const;
export type Quality = (typeof QUALITIES)[number];
export const STRENGTHS = ['light', 'normal', 'strong'] as const;
export type Strength = (typeof STRENGTHS)[number];

export interface SliceChoices {
  quality: Quality;
  strength: Strength;
  supports: boolean;
  /**
   * Key of the nozzle; null: none chosen. The server takes the printer's usual one then, the page proposes the mounted
   * one: so it names what it shows (`pinned`) before it has anything sliced.
   */
  nozzle: string | null;
  /** Null: the printer's usual one. */
  plate: PlateType | null;
  /** Key of the printing profile that stands in for the one of the quality; for people with "More options". */
  process: string | null;
  /** Walls and infill are those of that printing profile, not of the strength. */
  profileStrength: boolean;
  /** Key of the filament chosen for a printer slot, or for `SINGLE_MATERIAL`. */
  filaments: Record<string, string>;
  advanced: Record<string, string | number>;
}

/** Stands for the one material of a printer without a changer in `SliceChoices.filaments`. */
export const SINGLE_MATERIAL = 'single';

export const DEFAULT_CHOICES: SliceChoices = {
  quality: 'standard',
  strength: 'normal',
  supports: false,
  nozzle: null,
  plate: null,
  process: null,
  profileStrength: false,
  filaments: {},
  advanced: {},
};

/** Walls and infill of the three strengths. */
export const STRENGTH_SETTINGS: Record<Strength, { wall_loops: number; sparse_infill_density: number }> = {
  light: { wall_loops: 2, sparse_infill_density: 8 },
  normal: { wall_loops: 2, sparse_infill_density: 15 },
  strong: { wall_loops: 4, sparse_infill_density: 35 },
};

/** The printable space of a printer. */
export interface BuildVolume {
  /** Corners of the bed in mm. */
  bed: [number, number][];
  /** Areas of the bed nothing may stand on. */
  excluded: [number, number][][];
  height: number;
}

/** What an object is on every printer. */
export type CommonObject = Omit<PlateObject, 'x' | 'y' | 'slot' | 'paintSlots'>;
/** What an object is on one printer. */
export type PlateSpot = Pick<PlateObject, 'x' | 'y' | 'slot' | 'paintSlots'>;
/** The choices that are the same on every printer. */
export type CommonChoices = Pick<SliceChoices, 'quality' | 'strength' | 'supports' | 'advanced'>;
/** The choices each printer keeps of its own, apart from its part of `advanced`. */
export type PrinterChoices = Pick<SliceChoices, 'nozzle' | 'plate' | 'process' | 'profileStrength' | 'filaments'>;

/** The write that made each part what it is, by the id its writer gave; null while no write changed the part. */
export interface WriteIds {
  common: string | null;
  printer: string | null;
}

/** A file as it stands on one printer: what is common to all of them joined with that printer's own. */
export interface ProjectView {
  id: number;
  printerId: number;
  name: string;
  meshes: MeshInfo[];
  objects: PlateObject[];
  choices: SliceChoices;
  lastUsedAt: string;
  /** Stands for the plate and the choices and for who wrote them: never one of before after a change. */
  revision: string;
  writes: WriteIds;
  /** The file was never set up for this printer: what is shown was derived. */
  isNew: boolean;
}

/** A file without a printer: what its page needs before one is chosen. */
export interface ProjectHead {
  id: number;
  name: string;
  /** False for another person's file that the caller manages. */
  isOwn: boolean;
  /** Whose file it is, for others who may know who uses the printers. */
  owner: string | null;
  meshes: MeshInfo[];
  objects: CommonObject[];
  /** The printer to start with; null: the person chooses. */
  printerId: number | null;
}

/** Where a file stands on one printer. `none`: never sliced for it. */
export type PrinterFileState = 'ready' | 'outdated' | 'waiting' | 'running' | 'failed' | 'none';
/** Why a result is outdated. */
export type OutdatedReason = 'model' | 'printer';

export interface FilePrinterState {
  printerId: number;
  name: string;
  state: PrinterFileState;
  reason?: OutdatedReason;
}

/** One entry of the slicer page: a model, or a file that is sliced already. */
export interface LibraryEntry {
  kind: 'model' | 'sliced';
  id: number;
  name: string;
  userId: number;
  /** Who it belongs to; only told to managers who look at everybody's. */
  owner: string | null;
  lastUsedAt: string;
  /** How many colours the models have. */
  colors: number;
  /** The printers that say something about it; only ones the person may use. */
  printers: FilePrinterState[];
  /** An already sliced file that no printer is named for yet. */
  unassigned?: boolean;
}

/** A printer as the slicer page offers it. */
export interface SlicerPrinter {
  id: number;
  name: string;
  resourceId: number | null;
  online: boolean;
  /** File name endings the printer takes. */
  extensions: string[];
  /** Models can be sliced for it. */
  slices: boolean;
  /** Its printable space; null without profiles. */
  volume: BuildVolume | null;
}

/** What the slicer page and the sidebar entry need to know about the person. */
export interface SlicerOverview {
  /** The caller's own id. */
  userId: number;
  /** The page is offered: there is a slicer and the person has something to do with it. */
  offered: boolean;
  /** May see everybody's files. */
  manager: boolean;
  /** Printers the person may keep files for. */
  printers: SlicerPrinter[];
  /** A slicer connection is set up. */
  configured: boolean;
  /** False: the slicer does not answer right now. */
  available: boolean;
}

/** Why a printer cannot be given an already sliced file. */
export type SlicedRefusal = 'type' | 'model';

/** An uploaded sliced file and the printers that could print it. */
export interface SlicedFileView {
  id: number;
  name: string;
  printerModel: string | null;
  /** The printers it is offered on, of those the person may use. */
  printerIds: number[];
  /** It is also offered on printers the person may not use. */
  isElsewhere: boolean;
  candidates: {
    printerId: number;
    name: string;
    refusal: SlicedRefusal | null;
    /** The model named in the file is this printer's. */
    named: boolean;
  }[];
}

export const JOB_STATES = ['waiting', 'running', 'done', 'failed', 'cancelled'] as const;
export type JobState = (typeof JOB_STATES)[number];

export interface SliceStats {
  /** What it was sliced for. */
  nozzle: number | null;
  plate: PlateType | null;
  process: string | null;
  durationSeconds: number | null;
  grams: number | null;
  /** Part of `grams` that goes into colour changes, when more than one colour is printed. */
  wasteGrams: number | null;
  layers: number | null;
  filaments: {
    slot: number | null;
    type: string | null;
    color: string | null;
    grams: number | null;
    /** The filament profile it was sliced with. */
    material?: string;
  }[];
}

export interface Localized {
  en: string;
  de: string;
}

export interface JobView {
  id: number;
  projectId: number;
  /** The printer it was sliced for. */
  printerId: number;
  state: JobState;
  error: Localized | null;
  /** Things to know before printing, in plain words. */
  notices: Localized[];
  stats: SliceStats | null;
  /** The plate or the choices changed since this slice. */
  outdated: boolean;
  /** What changed, when outdated: the printer's profiles, or the file on it. */
  outdatedReason?: OutdatedReason;
  /** For a failed slice: the one before it that worked, which a failure does not take away. */
  previous?: JobView;
  /** The project's `revision` that `outdated` was told about. */
  revision: string;
  /** The kept file of the result, while it is still there. */
  fileId: number | null;
}

/** What the slicer page needs to know about a printer. */
export interface SlicerContext {
  /** A profile the printer slices with was removed: it cannot slice until a manager chooses again. */
  profileMissing?: boolean;
  printerId: number;
  printerName: string;
  /** The resource the printer belongs to; a print needs a session on it. */
  resourceId: number | null;
  /** The nozzles people may choose. */
  nozzles: NozzleView[];
  /** Key of the usual nozzle. */
  nozzle: string;
  /** Key of the offered nozzle the printer says it has; null when it says none, or one that is not offered. */
  mountedNozzle: string | null;
  /** Diameter the printer reports, whether or not it is offered. */
  mountedDiameter: number | null;
  plates: PlateType[];
  /** The usual one of them. */
  plate: PlateType;
  /** Loaded slots of a material changer; empty without one. */
  slots: FilamentSlot[];
  /** The loaded spool of a printer without a changer. */
  spool: FilamentSlot | null;
  /** The printer has a material changer but names nothing loaded, or has not been heard since the server started. */
  noMaterials: boolean;
  advanced: boolean;
  available: boolean;
  maxModelMb: number;
}

/** A profile that ships with OrcaSlicer, or one a manager imported. */
export type ProfileRef = { source: 'builtin'; vendor: string; name: string } | { source: 'imported'; id: number };

/** Which profiles a printer slices with. */
export interface SlicingSetup {
  /** Each nozzle people may choose is a printer profile of its own. */
  nozzles: { machine: ProfileRef; processes: Record<Quality, ProfileRef> }[];
  /** `profileKey` of the usual nozzle's printer profile. */
  nozzle: string;
  plates: PlateType[];
  plate: PlateType;
  /** Keys of the filaments people may choose; null: all that fit. */
  filaments: string[] | null;
}

/** Names a profile within a printer's settings and choices. */
export const profileKey = (ref: ProfileRef): string => (ref.source === 'builtin' ? ref.name : importedKey(ref.id));
export const importedKey = (id: number): string => `imported:${id}`;
/** Its key says nothing to people, and its name is gone with it. */
export const isImportedKey = (key: string): boolean => key.startsWith('imported:');

/** One nozzle of a printer, as far as it is needed before its profiles are read. */
export interface NozzleView {
  key: string;
  /** Name of the printer profile. */
  name: string;
  diameter: number;
  volume: BuildVolume;
  limits: PrinterLimits;
}

/** A printing profile people may slice with. */
export interface OfferedProcess {
  key: string;
  name: string;
  layerHeight: number | null;
  /** Its values by option key. */
  defaults: Record<string, string>;
}

/** The profiles that go with one nozzle of a printer. */
export interface NozzleProfiles {
  nozzle: string;
  /** Key of the printing profile of each quality. */
  qualities: Record<Quality, string>;
  /** All that fit for people with "More options", else those of the qualities. */
  processes: OfferedProcess[];
  filaments: OfferedFilament[];
  /** Keys of the filaments the printer profile names as its usual ones. */
  usualFilaments: string[];
}

/** What a printer has loaded in one place. */
export interface FilamentSlot {
  slot: number;
  name: string;
  type: string | null;
  color: string | null;
  /** The maker's id of the filament, when the printer reads it from the spool. */
  filamentId?: string | null;
}
