// The sliced layers as solid plastic, shown up to the chosen layer.
import { Box3, Mesh, type InstancedBufferGeometry, type ShaderMaterial } from 'three';
import type { BuildVolume } from '../../../../shared/slicer/types';
import type { LayerPath } from './meshData';
import { createStage } from './stage';
import { createTrackMaterial, ROUGH_INDICES, trackGeometry, type ColorBy } from './trackMaterial';

/** Prints with more lines than this are drawn a little rougher while the view moves. */
const HEAVY = 150_000;

/** Where the print is, without what the printer does at the edge of the plate before it begins. */
function boxOf({ features, feature, lines, layers }: LayerPath): Box3 {
  const box = new Box3();
  const start = features.indexOf('Custom');
  for (let i = 0; i < feature.length; i++) {
    if (feature[i] === start) continue;
    for (const at of [i * 4, i * 4 + 2]) {
      box.min.x = Math.min(box.min.x, lines[at]);
      box.max.x = Math.max(box.max.x, lines[at]);
      box.min.y = Math.min(box.min.y, lines[at + 1]);
      box.max.y = Math.max(box.max.y, lines[at + 1]);
    }
  }
  box.min.z = 0;
  box.max.z = layers.at(-1)?.z ?? 0;
  return box;
}

export function createLayerScene(host: HTMLElement, volume: BuildVolume, path: LayerPath) {
  const stage = createStage(host, volume);
  const { material, paint, size, dispose } = createTrackMaterial();
  const geometry = trackGeometry(path);
  const tracks = new Mesh<InstancedBufferGeometry, ShaderMaterial>(geometry, material);
  // Its size is only known to the shader.
  tracks.frustumCulled = false;
  tracks.onBeforeRender = (renderer) => size(renderer.domElement.width, renderer.domElement.height);
  stage.scene.add(tracks);
  const box = boxOf(path);
  if (!box.isEmpty()) stage.lookAt(box);

  if (path.feature.length > HEAVY) {
    stage.controls.addEventListener('start', () => geometry.setDrawRange(0, ROUGH_INDICES));
    stage.controls.addEventListener('end', () => {
      geometry.setDrawRange(0, Infinity);
      stage.draw();
    });
  }

  return {
    paint(by: ColorBy, colors: readonly string[], hidden: ReadonlySet<number>) {
      paint(by, colors, hidden);
      stage.draw();
    },
    /** Shows the layers up to `layer`, counted from 0. */
    upTo(layer: number) {
      const last = path.layers[Math.min(layer, path.layers.length - 1)];
      geometry.instanceCount = last ? last.start + last.count : 0;
      stage.draw();
    },
    setInsets: stage.setInsets,
    dispose() {
      geometry.dispose();
      dispose();
      stage.dispose();
    },
  };
}
