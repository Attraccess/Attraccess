// What the slicer specs share: a printer, a project with one model and a finished slice of it.
import type { JobView, PlateObject, ProjectView, SlicerContext } from '../../shared/slicer/types';

export const slicerContext: SlicerContext = {
  printerId: 3,
  printerName: 'Ender',
  resourceId: 2,
  volume: {
    bed: [
      [0, 0],
      [180, 0],
      [180, 180],
      [0, 180],
    ],
    excluded: [],
    height: 180,
  },
  nozzle: 0.4,
  layerHeights: { fine: 0.12, standard: 0.2, fast: 0.28 },
  limits: {
    minLayerHeight: 0.08,
    maxLayerHeight: 0.28,
    maxSpeed: 500,
    maxNozzleTemperature: 300,
    maxBedTemperature: 100,
    plateTypes: ['Textured PEI Plate'],
  },
  defaults: { fine: {}, standard: {}, fast: {} },
  materials: [{ name: 'PLA', type: 'PLA' }],
  slots: [],
  spool: null,
  noMaterials: false,
  advanced: true,
  available: true,
  maxModelMb: 100,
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
  choices: { quality: 'standard', strength: 'normal', supports: false, material: null, advanced: {} },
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
  stats: { durationSeconds: 60, grams: 3, wasteGrams: null, layers: 10, filaments: [] },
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
