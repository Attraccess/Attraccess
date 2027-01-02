// What the slicer specs share: a printer, a project with one model and a finished slice of it.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import type { OfferedFilament } from '../../shared/slicer/materials';
import type { PrinterLimits } from '../../shared/slicer/options';
import {
  DEFAULT_CHOICES,
  type BuildVolume,
  type JobView,
  type NozzleProfiles,
  type NozzleView,
  type PlateObject,
  type ProjectView,
  type SlicerContext,
} from '../../shared/slicer/types';
import type { Room } from './slicer/EditorLayout';

const volume: BuildVolume = {
  bed: [
    [0, 0],
    [180, 0],
    [180, 180],
    [0, 180],
  ],
  excluded: [],
  height: 180,
};
const limits: PrinterLimits = {
  minLayerHeight: 0.08,
  maxLayerHeight: 0.28,
  maxSpeed: 500,
  maxNozzleTemperature: 300,
  maxBedTemperature: 100,
};

export const slicerNozzle: NozzleView = { key: 'n04', name: 'Ender 0.4 nozzle', diameter: 0.4, volume, limits };

/** A wide window with nothing over the canvas. */
export const canvasRoom: Room = {
  isSheet: false,
  toolColumns: 1,
  insets: { left: 0, right: 0, top: 0, bottom: 0 },
  corner: 0,
  cornerWidth: 0,
};

export const slicerContext: SlicerContext = {
  printerId: 3,
  printerName: 'Ender',
  resourceId: 2,
  nozzles: [slicerNozzle],
  nozzle: 'n04',
  mountedNozzle: null,
  mountedDiameter: null,
  plates: ['Textured PEI Plate'],
  plate: 'Textured PEI Plate',
  slots: [],
  spool: null,
  noMaterials: false,
  advanced: true,
  available: true,
  maxModelMb: 100,
};

export const offeredFilament = (name: string, type: string, patch: Partial<OfferedFilament> = {}): OfferedFilament => ({
  key: name,
  name,
  type,
  filamentId: null,
  defaults: {},
  bed: {},
  maxNozzleTemperature: null,
  ...patch,
});

export const nozzleProfiles: NozzleProfiles = {
  nozzle: 'n04',
  qualities: { fine: '0.12 Fine', standard: '0.20 Standard', fast: '0.28 Draft' },
  processes: [
    { key: '0.12 Fine', name: '0.12 Fine', layerHeight: 0.12, defaults: { layer_height: '0.12' } },
    { key: '0.20 Standard', name: '0.20 Standard', layerHeight: 0.2, defaults: { layer_height: '0.2' } },
    { key: '0.28 Draft', name: '0.28 Draft', layerHeight: 0.28, defaults: { layer_height: '0.28' } },
    {
      key: '0.20 Strength',
      name: '0.20 Strength',
      layerHeight: 0.2,
      defaults: { layer_height: '0.2', wall_loops: '6' },
    },
  ],
  filaments: [offeredFilament('PLA', 'PLA')],
  usualFilaments: ['PLA'],
};

export const plateObject: PlateObject = {
  id: 'o1',
  meshId: 'm1',
  name: 'bracket',
  x: 40,
  y: 40,
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
  slot: null,
  paintSlots: [],
};

export const slicerProject: ProjectView = {
  id: 5,
  printerId: 3,
  name: 'bracket',
  meshes: [
    {
      id: 'm1',
      name: 'bracket',
      triangles: 1,
      size: [50, 50, 10],
      color: null,
      paintColors: [],
      colorsDropped: false,
    },
  ],
  objects: [plateObject],
  choices: DEFAULT_CHOICES,
  lastUsedAt: '2026-01-02T10:00:00.000Z',
  revision: 'r1',
  writes: { common: null, printer: null },
  isNew: false,
};

export const doneJob: JobView = {
  id: 1,
  projectId: 5,
  printerId: 3,
  state: 'done',
  error: null,
  notices: [],
  stats: {
    nozzle: 0.4,
    plate: 'Textured PEI Plate',
    process: '0.20 Standard',
    durationSeconds: 60,
    grams: 3,
    wasteGrams: null,
    layers: 10,
    filaments: [],
  },
  outdated: false,
  revision: 'r1',
  fileId: 9,
};

/** One upright triangle of the given width and depth, as the API sends a mesh. */
export function meshBytes(width: number, depth: number): ArrayBuffer {
  const data = new ArrayBuffer(4 + 36 + 1);
  new DataView(data).setUint32(0, 1, true);
  new Float32Array(data, 4, 9).set([0, 0, 0, width, 0, 0, 0, depth, 10]);
  return data;
}

/** Clicks a tool of the canvas unless it is on already, and gives the field of it with that name. */
export async function toolField(name: string): Promise<HTMLInputElement> {
  const tool = /^Position/.test(name) ? 'Move' : /^Turn/.test(name) ? 'Rotate' : 'Size';
  await pickTool(tool);
  return screen.findByRole<HTMLInputElement>('textbox', { name });
}

/** Presses a button once it can be: the tools need a part with its model, printing needs to know the printer. */
export async function pickTool(name: string): Promise<void> {
  const tool = await screen.findByRole<HTMLButtonElement>('button', { name });
  await waitFor(() => expect(tool.disabled).toBe(false));
  if (tool.getAttribute('aria-pressed') !== 'true') fireEvent.click(tool);
}

/** Turns the selected part around the upright axis. */
export async function turnPart(): Promise<void> {
  await pickTool('Rotate');
  fireEvent.click(await screen.findByRole('button', { name: '90° around Z' }));
}

/** What the layout asks for and jsdom does not have. */
export function stubLayout(): void {
  Element.prototype.getAnimations = () => [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
}
