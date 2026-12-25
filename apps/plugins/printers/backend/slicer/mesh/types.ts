/** One object of an uploaded model, in mm, centred on its footprint with its lowest point at z = 0. */
export interface SourceMesh {
  name: string;
  /** x, y, z per vertex. */
  positions: Float32Array;
  /** Three vertex numbers per triangle. */
  indices: Uint32Array;
  /** The object's own colour, `#rrggbb`. */
  color: string | null;
  /** Painted colours; paint state n means `paintColors[n - 1]`, state 0 the object's colour. */
  paintColors: string[];
  /** Per triangle OrcaSlicer's paint string (see paint.ts), or null; null as a whole when nothing is painted. */
  paint: (string | null)[] | null;
  colorsDropped: boolean;
}

export type ModelErrorCode =
  'model_unreadable' | 'model_empty' | 'model_too_large' | 'model_too_complex' | 'model_sliced';

export class ModelError extends Error {
  constructor(readonly code: ModelErrorCode) {
    super(code);
  }
}

export interface ModelLimits {
  maxTriangles: number;
  maxUnpackedBytes: number;
}

export const MODEL_EXTENSIONS = ['.stl', '.3mf', '.obj'] as const;
