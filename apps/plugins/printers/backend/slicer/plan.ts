// From a project and a printer's settings to what the sidecar is asked: the plate, the profiles and the changed
// settings. Everything that can be refused without slicing is refused here.
import type { ProfileSelection, ProfileValues } from '@attraccess/slicer-contract';
import { colorUses, printedColor, slotPicker } from '../../shared/slicer/colors';
import {
  boundsOf,
  footprint,
  placedPositions,
  placementIssue,
  towerPosition,
  type Rect,
} from '../../shared/slicer/geometry';
import { HIGH_TEMPERATURE, materialFor, nozzleLimit } from '../../shared/slicer/materials';
import { invalidOption, SLICE_OPTIONS, type PlateType, type SliceOption } from '../../shared/slicer/options';
import {
  STRENGTH_SETTINGS,
  type FilamentSlot,
  type PlateObject,
  type SliceChoices,
  type SlicingSetup,
} from '../../shared/slicer/types';
import { PrinterFailure } from '../control/failure';
import { mixesSpools } from '../control/materials';
import { writePlate, type PlateEntry } from './plate-3mf';
import type { SourceMesh } from './mesh/types';
import type { MachineCache } from './profiles.service';

export interface PlanInput {
  objects: PlateObject[];
  /** By mesh id. */
  meshes: ReadonlyMap<string, SourceMesh>;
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
  plate: Buffer;
  filaments: PlannedFilament[];
  /** Overrides of the process and of each filament. */
  processOverrides: ProfileValues;
  filamentOverrides: ProfileValues[];
  /** Footprints of the objects, to check where the prime tower ended up. */
  footprints: Rect[];
  /** A coloured model on a printer that prints one material. */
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

export function planSlice(input: PlanInput): Plan {
  const { objects, meshes, choices, setup, machine, slots } = input;
  if (objects.length === 0) throw new PrinterFailure('no_objects');

  const meshOf = (object: PlateObject): SourceMesh => {
    const mesh = meshes.get(object.meshId);
    if (!mesh) throw new PrinterFailure('invalid_project');
    return mesh;
  };
  const footprints = objects.map((object) => {
    const bounds = boundsOf(placedPositions(meshOf(object).positions, object));
    const issue = placementIssue(bounds, machine.volume);
    if (issue) throw new PrinterFailure(issue, { name: object.name });
    return footprint(bounds);
  });

  const changer = slots.length > 0;
  const chosenSlots: number[] = [];
  const extruderOf = (slot: number): number => {
    const known = chosenSlots.indexOf(slot);
    return known < 0 ? chosenSlots.push(slot) : known + 1;
  };
  const pick = slotPicker(objects, (id) => meshes.get(id), slots);
  const slotFor = (chosen: number | null, color: string | null): number => pick(chosen, color) as number;

  let colorsReduced = false;
  const entries: PlateEntry[] = objects.map((object) => {
    const mesh = meshOf(object);
    if (!changer && mesh.paintColors.length > 0) colorsReduced = true;
    const extruder = changer ? extruderOf(slotFor(object.slot, mesh.color)) : 1;
    const paintExtruders = changer
      ? mesh.paintColors.map((color, index) => extruderOf(slotFor(object.paintSlots[index] ?? null, color)))
      : mesh.paintColors.map(() => 1);
    return { mesh, placement: object, name: object.name, extruder, paintExtruders };
  });
  if (mixesSpools(chosenSlots)) throw new PrinterFailure('mixed_spools');
  if (!changer) {
    const colours = new Set(objects.map((object) => meshOf(object).color).filter(Boolean));
    if (colours.size > 1) colorsReduced = true;
  }

  /** The colours of the file each printed colour stands for. */
  const printed = new Map<string, Set<string>>();
  for (const { chosen, color } of changer ? colorUses(objects, (id) => meshes.get(id)) : []) {
    const slot = slots.find((item) => item.slot === pick(chosen, color));
    if (!slot || !color) continue;
    printed.set(printedColor(slot), (printed.get(printedColor(slot)) ?? new Set()).add(color.toLowerCase()));
  }

  const materials = setup.materials.map(({ name }) => ({ name, type: machine.materialTypes[name] ?? null }));
  const offered = (type: string | null, chosen: string | null) => materialFor(type, chosen, materials);
  const filaments: PlannedFilament[] = changer
    ? chosenSlots.map((number) => {
        const slot = slots.find((item) => item.slot === number) as FilamentSlot;
        const material = offered(slot.type, choices.material);
        return { slot: number, type: slot.type ?? machine.materialTypes[material], color: slot.color, material };
      })
    : [
        (() => {
          const material = offered(choices.material ? null : (input.spool?.type ?? null), choices.material);
          return {
            slot: null,
            type: machine.materialTypes[material] ?? null,
            color: input.spool?.color ?? meshOf(objects[0]).color,
            material,
          };
        })(),
      ];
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

  const strength = STRENGTH_SETTINGS[choices.strength];
  const processOverrides: ProfileValues = {
    wall_loops: String(strength.wall_loops),
    sparse_infill_density: `${strength.sparse_infill_density}%`,
    enable_support: choices.supports ? '1' : '0',
    ...(choices.supports ? { support_type: 'tree(auto)' } : {}),
    curr_bed_type: setup.plateType,
    enable_prime_tower: filaments.length > 1 ? '1' : '0',
    ...advancedOverrides(choices.advanced, 'process'),
  };
  if (filaments.length > 1) {
    const at = towerPosition(footprints, machine.volume, [machine.towerWidth, machine.towerWidth]);
    if (!at) throw new PrinterFailure('tower_no_room');
    processOverrides['wipe_tower_x'] = [String(at[0])];
    processOverrides['wipe_tower_y'] = [String(at[1])];
  }
  const changedFilament = advancedOverrides(choices.advanced, 'filament');
  return {
    plate: writePlate(entries),
    filaments,
    processOverrides,
    filamentOverrides: filaments.map((filament) => ({
      ...(filament.color ? { filament_colour: [filament.color] } : {}),
      ...changedFilament,
    })),
    footprints,
    colorsReduced,
    colorsDropped: objects.some((object) => meshOf(object).colorsDropped),
    colorsMerged: [...printed.values()].some((colors) => colors.size > 1),
  };
}

export const withOverrides = (selection: ProfileSelection, overrides: ProfileValues): ProfileSelection => ({
  ...selection,
  overrides,
});
