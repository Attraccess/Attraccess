import { ModelError, type ModelLimits } from './types';

/** Objects may be made of others; no real model names this many. */
const MAX_COMPONENTS = 10_000;

/** What reading one 3MF may use up. A small file can name the same object again and again, or paint without end. */
export class ModelBudget {
  private readonly left: Record<'triangles' | 'vertices' | 'components' | 'paintedParts', number>;

  constructor({ maxTriangles }: Pick<ModelLimits, 'maxTriangles'>) {
    this.left = {
      triangles: maxTriangles,
      vertices: maxTriangles * 3,
      components: MAX_COMPONENTS,
      // The editor draws every painted part as a triangle of its own.
      paintedParts: maxTriangles * 2,
    };
  }

  use(what: keyof ModelBudget['left'], count = 1): void {
    this.left[what] -= count;
    if (this.left[what] < 0) throw new ModelError('model_too_complex');
  }
}
