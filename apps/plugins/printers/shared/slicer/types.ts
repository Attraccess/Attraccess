// What the slicer pages and the API exchange.
import type { MaterialProfile } from './materials';
import type { PrinterLimits } from './options';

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
}

export const QUALITIES = ['fine', 'standard', 'fast'] as const;
export type Quality = (typeof QUALITIES)[number];
export const STRENGTHS = ['light', 'normal', 'strong'] as const;
export type Strength = (typeof STRENGTHS)[number];

export interface SliceChoices {
  quality: Quality;
  strength: Strength;
  supports: boolean;
  /** Material for printers without a changer: a name of the offered materials. */
  material: string | null;
  advanced: Record<string, string | number>;
}

export const DEFAULT_CHOICES: SliceChoices = {
  quality: 'standard',
  strength: 'normal',
  supports: false,
  material: null,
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

export interface ProjectView {
  id: number;
  printerId: number;
  name: string;
  meshes: MeshInfo[];
  objects: PlateObject[];
  choices: SliceChoices;
  lastUsedAt: string;
  /** Stands for the plate and the choices: another one after every change of them. */
  revision: string;
}

export const JOB_STATES = ['waiting', 'running', 'done', 'failed', 'cancelled'] as const;
export type JobState = (typeof JOB_STATES)[number];

export interface SliceStats {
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
    /** The offered material it was sliced with. */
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
  state: JobState;
  error: Localized | null;
  /** Things to know before printing, in plain words. */
  notices: Localized[];
  stats: SliceStats | null;
  /** The plate or the choices changed since this slice. */
  outdated: boolean;
  /** The project's `revision` that `outdated` was told about. */
  revision: string;
  /** Set once the result was saved to "My files". */
  fileId: number | null;
}

/** What the slicer page needs to know about a printer. */
export interface SlicerContext {
  printerId: number;
  printerName: string;
  /** The resource the printer belongs to; a print needs a session on it. */
  resourceId: number | null;
  volume: BuildVolume;
  nozzle: number;
  /** Layer height per quality, for the labels. */
  layerHeights: Record<Quality, number | null>;
  limits: PrinterLimits;
  /** The values of the process profiles per quality; `shownDefaults` adds what the choices and the material change. */
  defaults: Record<string, Record<string, string>>;
  materials: { name: string; type: string | null; profile?: MaterialProfile }[];
  /** Loaded slots of a material changer; empty without one. */
  slots: { slot: number; name: string; type: string | null; color: string | null }[];
  /** The loaded spool of a printer without a changer. */
  spool: { slot: number; name: string; type: string | null; color: string | null } | null;
  /** The printer has a material changer but names nothing loaded, or has not been heard since the server started. */
  noMaterials: boolean;
  advanced: boolean;
  available: boolean;
  maxModelMb: number;
}

/** A profile that ships with OrcaSlicer, or one a manager imported. */
export type ProfileRef = { source: 'builtin'; vendor: string; name: string } | { source: 'imported'; id: number };

/** Which profiles a printer slices with. The nozzle is part of the printer profile. */
export interface SlicingSetup {
  machine: ProfileRef;
  plateType: string;
  /** The materials people may choose, each with its filament profile. */
  materials: { name: string; profile: ProfileRef }[];
  processes: Record<Quality, ProfileRef>;
  /** The built-in printer profile whose processes and filaments the settings offer, also beside an imported one. */
  base?: { vendor: string; machine: string } | null;
}

export type FilamentSlot = SlicerContext['slots'][number];
