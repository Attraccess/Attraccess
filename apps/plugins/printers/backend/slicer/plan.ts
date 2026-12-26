// From a project and a printer's settings to what the sidecar is asked: the plate, the profiles and the changed
// settings. Everything that can be refused without slicing is refused here.
import type { ProfileSelection, ProfileValues } from '@attraccess/slicer-contract';
import { colorUses, printedColor, slotPicker } from '../../shared/slicer/colors';
import { around, placementIssue, towerPosition, type Rect } from '../../shared/slicer/geometry';
import { HIGH_TEMPERATURE, isOffered, materialFor, nozzleLimit } from '../../shared/slicer/materials';
import { invalidOption, SLICE_OPTIONS, type PlateType, type SliceOption } from '../../shared/slicer/options';
import {
  STRENGTH_SETTINGS,
  type FilamentSlot,
  type MeshInfo,
  type PlateObject,
  type SliceChoices,
  type SlicingSetup,
  type Vec3,
} from '../../shared/slicer/types';
import { PrinterFailure } from '../control/failure';
import { mixesSpools } from '../control/materials';
import type { StoredEntry } from './heavy/tasks';
import type { MachineCache } from './profiles.service';

export interface PlanInput {
  objects: PlateObject[];
  /** By mesh id. */
  meshes: ReadonlyMap<string, MeshInfo>;
  /** Extents of each object as it stands. */
  extents: readonly Vec3[];
  choices: SliceChoices;
  setup: SlicingSetup;
  machine: MachineCache;
  /** Loaded slots of a material changer; empty without one. */
  slots: FilamentSlot[];
  /** The loaded spool of a printer without a changer, when it says what that is. */
  spool: FilamentSlot | null;
}

export interface PlannedFilament {
  /** Printer slot, or null without a changer. */
  slot: number | null;
  type: string | null;
  color: string | null;
  material: string;
}

export interface Plan {
  /** The objects of the plate with their extruders. */
  entries: StoredEntry[];
  filaments: PlannedFilament[];
  /** Overrides of the process and of each filament. */
  processOverrides: ProfileValues;
  filamentOverrides: ProfileValues[];
  /** Footprints of the objects, to check where the prime tower ended up. */
  footprints: Rect[];
  /** A coloured model that prints in one material. */
  colorsReduced: boolean;
  colorsDropped: boolean;
  /** Different colours of the file print in the same colour. */
  colorsMerged: boolean;
}

const profileValue = (option: SliceOption, value: string | number): string =>
  option.type === 'percent' ? `${value}%` : String(value);

/** The changed settings of one profile kind, in the form the slicer reads them. */
export function advancedOverrides(values: Record<string, string | number>, target: 'process' | 'filament') {
  const result: ProfileValues = {};
  for (const option of SLICE_OPTIONS) {
    const value = values[option.key];
    if (option.target !== target || value === undefined) continue;
    for (const key of option.profileKeys ?? [option.key]) {
      const text = profileValue(option, value);
      // Filament settings are lists, one value per nozzle.
      result[key] = target === 'filament' ? [text] : text;
    }
  }
  return result;
}

type MeshOf = (object: PlateObject) => MeshInfo;

function footprintsOf({ objects, extents, machine }: PlanInput): Rect[] {
  return objects.map((object, index) => {
    const [width, depth, height] = extents[index];
    const rect = around([object.x, object.y], [width, depth]);
    const bounds = { min: [rect.minX, rect.minY, 0] as Vec3, max: [rect.maxX, rect.maxY, height] as Vec3 };
    const issue = placementIssue(bounds, machine.volume);
    if (issue) throw new PrinterFailure(issue, { name: object.name });
    return rect;
  });
}

interface Coloured {
  entries: StoredEntry[];
  filaments: PlannedFilament[];
  colorsReduced: boolean;
  colorsMerged: boolean;
}

const entryOf = (object: PlateObject, extruder: number, paintExtruders: number[]): StoredEntry => ({
  meshId: object.meshId,
  placement: { x: object.x, y: object.y, rotation: object.rotation, scale: object.scale },
  name: object.name,
  extruder,
  paintExtruders,
});

const materialsOf = ({ setup, machine }: PlanInput) =>
  setup.materials.map(({ name }) => ({ name, type: machine.materialTypes[name] ?? null }));

/** Everything in the one material the printer has loaded. */
function inOneMaterial(input: PlanInput, meshOf: MeshOf): Coloured {
  const { objects, choices, machine, spool } = input;
  const material = materialFor(choices.material ? null : (spool?.type ?? null), choices.material, materialsOf(input));
  const own = new Set(objects.map((object) => meshOf(object).color).filter(Boolean));
  return {
    entries: objects.map((object) =>
      entryOf(
        object,
        1,
        meshOf(object).paintColors.map(() => 1),
      ),
    ),
    filaments: [
      {
        slot: null,
        type: machine.materialTypes[material] ?? null,
        color: spool?.color ?? meshOf(objects[0]).color,
        material,
      },
    ],
    colorsReduced: own.size > 1 || objects.some((object) => meshOf(object).paintColors.length > 0),
    colorsMerged: false,
  };
}

/** Each colour in a slot of the material changer. */
function inSlots(input: PlanInput, meshOf: MeshOf): Coloured {
  const { objects, choices, machine, slots, meshes } = input;
  const materials = materialsOf(input);
  const pick = slotPicker(
    objects,
    (id) => meshes.get(id),
    slots,
    (slot) => isOffered(slot.type, materials),
  );
  const chosenSlots: number[] = [];
  const extruderFor = (chosen: number | null, color: string | null): number => {
    const slot = pick(chosen, color) as number;
    const known = chosenSlots.indexOf(slot);
    return known < 0 ? chosenSlots.push(slot) : known + 1;
  };
  const entries = objects.map((object) => {
    const mesh = meshOf(object);
    const extruder = extruderFor(object.slot, mesh.color);
    return entryOf(
      object,
      extruder,
      mesh.paintColors.map((color, index) => extruderFor(object.paintSlots[index] ?? null, color)),
    );
  });
  if (mixesSpools(chosenSlots)) throw new PrinterFailure('mixed_spools');

  /** The colours of the file each printed colour stands for. */
  const printed = new Map<string, Set<string>>();
  for (const { chosen, color } of colorUses(objects, (id) => meshes.get(id))) {
    const slot = slots.find((item) => item.slot === pick(chosen, color));
    if (!slot || !color) continue;
    printed.set(printedColor(slot), (printed.get(printedColor(slot)) ?? new Set()).add(color.toLowerCase()));
  }
  const filaments = chosenSlots.map((number) => {
    const slot = slots.find((item) => item.slot === number) as FilamentSlot;
    // Sliced as another material it would print too hot or too cold.
    if (slot.type && !isOffered(slot.type, materials))
      throw new PrinterFailure('material_not_offered', { material: slot.type });
    const material = materialFor(slot.type, choices.material, materials);
    return { slot: number, type: slot.type ?? machine.materialTypes[material], color: slot.color, material };
  });
  return {
    entries,
    filaments,
    colorsReduced: false,
    colorsMerged: [...printed.values()].some((colors) => colors.size > 1),
  };
}

/** Refuses materials, temperatures and plates that do not go together. */
function requireSuitable({ choices, setup, machine }: PlanInput, filaments: readonly PlannedFilament[]): void {
  if (new Set(filaments.map((filament) => HIGH_TEMPERATURE.test(filament.type ?? ''))).size > 1)
    throw new PrinterFailure('mixed_materials');
  const profiles = filaments.map((filament) => machine.filaments?.[filament.material]);
  // A changed temperature goes into every filament, so it has to suit each of them.
  const refused = invalidOption(choices.advanced, {
    ...machine.limits,
    maxNozzleTemperature: nozzleLimit(profiles) ?? machine.limits.maxNozzleTemperature,
  });
  if (refused) throw new PrinterFailure('invalid_option', { key: refused });
  // A profile says 0 for a plate the material does not go on: the printer would print on a cold bed.
  const plateType = (choices.advanced['curr_bed_type'] ?? setup.plateType) as PlateType;
  if (profiles.some((profile) => profile?.bed[plateType] === 0)) throw new PrinterFailure('plate_material');
}

function processOverridesOf({ choices, setup, machine }: PlanInput, footprints: Rect[], colors: number): ProfileValues {
  const strength = STRENGTH_SETTINGS[choices.strength];
  const overrides: ProfileValues = {
    wall_loops: String(strength.wall_loops),
    sparse_infill_density: `${strength.sparse_infill_density}%`,
    enable_support: choices.supports ? '1' : '0',
    ...(choices.supports ? { support_type: 'tree(auto)' } : {}),
    curr_bed_type: setup.plateType,
    enable_prime_tower: colors > 1 ? '1' : '0',
    ...advancedOverrides(choices.advanced, 'process'),
  };
  if (colors < 2) return overrides;
  const at = towerPosition(footprints, machine.volume, [machine.towerWidth, machine.towerWidth]);
  if (!at) throw new PrinterFailure('tower_no_room');
  return { ...overrides, wipe_tower_x: [String(at[0])], wipe_tower_y: [String(at[1])] };
}

export function planSlice(input: PlanInput): Plan {
  const { objects, meshes, choices } = input;
  if (objects.length === 0) throw new PrinterFailure('no_objects');
  const meshOf = (object: PlateObject): MeshInfo => {
    const mesh = meshes.get(object.meshId);
    if (!mesh) throw new PrinterFailure('invalid_project');
    return mesh;
  };
  const footprints = footprintsOf(input);
  const coloured = input.slots.length > 0 ? inSlots(input, meshOf) : inOneMaterial(input, meshOf);
  requireSuitable(input, coloured.filaments);
  const changedFilament = advancedOverrides(choices.advanced, 'filament');
  return {
    ...coloured,
    processOverrides: processOverridesOf(input, footprints, coloured.filaments.length),
    filamentOverrides: coloured.filaments.map((filament) => ({
      ...(filament.color ? { filament_colour: [filament.color] } : {}),
      ...changedFilament,
    })),
    footprints,
    colorsDropped: objects.some((object) => meshOf(object).colorsDropped),
  };
}

export const withOverrides = (selection: ProfileSelection, overrides: ProfileValues): ProfileSelection => ({
  ...selection,
  overrides,
});
