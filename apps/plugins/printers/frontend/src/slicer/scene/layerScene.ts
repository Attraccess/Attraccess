// The sliced layers as lines, shown up to the chosen layer.
import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments, SRGBColorSpace } from 'three';
import type { BuildVolume } from '../../../../shared/slicer/types';
import type { LayerPath } from './meshData';
import { createStage } from './stage';

/** A filament colour as a line: white on a light page and black on a dark one would not be seen. */
function visible(color: string): Color {
  const hsl = new Color(color).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  return new Color().setHSL(hsl.h, hsl.s, Math.min(0.72, Math.max(0.3, hsl.l)), SRGBColorSpace);
}

export function createLayerScene(host: HTMLElement, volume: BuildVolume) {
  const stage = createStage(host, volume);
  let lines: LineSegments<BufferGeometry, LineBasicMaterial> | null = null;
  let path: LayerPath | null = null;

  const clear = () => {
    if (!lines) return;
    stage.scene.remove(lines);
    lines.geometry.dispose();
    lines.material.dispose();
    lines = null;
  };

  return {
    /** `colors` holds one colour per segment key: tool or feature. */
    show(next: LayerPath, colors: string[], by: 'tool' | 'feature') {
      clear();
      path = next;
      const count = next.feature.length;
      const positions = new Float32Array(count * 6);
      const tints = new Float32Array(count * 6);
      const palette = colors.map((color) => (by === 'tool' ? visible(color) : new Color(color)));
      const keys = by === 'tool' ? next.tool : next.feature;
      for (const layer of next.layers)
        for (let i = layer.start; i < layer.start + layer.count; i++) {
          positions.set(
            [next.lines[i * 4], next.lines[i * 4 + 1], layer.z, next.lines[i * 4 + 2], next.lines[i * 4 + 3], layer.z],
            i * 6,
          );
          const color = palette[keys[i] % palette.length];
          color.toArray(tints, i * 6);
          color.toArray(tints, i * 6 + 3);
        }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      geometry.setAttribute('color', new BufferAttribute(tints, 3));
      lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true }));
      stage.scene.add(lines);
      stage.draw();
    },
    /** Shows the layers up to `layer`, counted from 0. */
    upTo(layer: number) {
      const last = path?.layers[Math.min(layer, path.layers.length - 1)];
      if (!lines || !last) return;
      lines.geometry.setDrawRange(0, (last.start + last.count) * 2);
      stage.draw();
    },
    picture: () => stage.picture(),
    dispose() {
      clear();
      stage.dispose();
    },
  };
}
