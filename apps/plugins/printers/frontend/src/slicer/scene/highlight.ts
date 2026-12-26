// Marks the selected object of the plate: an outline around its shape as seen, and a dashed frame around its footprint.
// Both are drawn over the view and are not part of the stored picture. Used by plateScene.
import {
  Box3,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type BufferGeometry,
  type Camera,
  type WebGLRenderer,
} from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** Width of the outline outwards from the object, in CSS pixels. */
const OUTLINE = 6;
/** Room between the object and its frame on the plate: in mm, and at least this many CSS pixels, outside the outline. */
const MARGIN = 3;
const MARGIN_PIXELS = 14;

// From the object outwards: dark, cyan, dark, white. One of them stands out against any model colour, light or dark.
const SHADER = {
  vertexShader: `
    varying vec2 at;
    void main() {
      at = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D mask;
    uniform vec2 texel;
    varying vec2 at;
    void main() {
      if (texture2D(mask, at).a > 0.5) discard;
      float nearest = 100.0;
      for (int step = 1; step <= ${OUTLINE * 2}; step++) {
        float radius = float(step) * 0.5;
        for (int turn = 0; turn < 16; turn++) {
          float angle = float(turn) * 0.3926991;
          if (texture2D(mask, at + vec2(cos(angle), sin(angle)) * radius * texel).a > 0.5) nearest = radius;
        }
        if (nearest < 100.0) break;
      }
      if (nearest > ${OUTLINE}.0) discard;
      vec3 dark = vec3(0.043, 0.231, 0.275);
      vec3 cyan = vec3(0.145, 0.765, 0.890);
      vec3 color = nearest <= 1.5 ? dark : nearest <= 4.0 ? cyan : nearest <= 5.0 ? dark : vec3(1.0);
      gl_FragColor = vec4(color, 1.0);
    }`,
};

export function createHighlight() {
  const target = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const maskScene = new Scene();
  const maskMaterial = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
  const shape = new Mesh<BufferGeometry, MeshBasicMaterial>(undefined, maskMaterial);
  shape.frustumCulled = false;
  maskScene.add(shape);
  const outline = new ShaderMaterial({
    ...SHADER,
    uniforms: { mask: { value: target.texture }, texel: { value: new Vector2() } },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(outline);

  const frameScene = new Scene();
  const edge = new LineMaterial({ color: 0x0b3b46, linewidth: 5 });
  const dashes = new LineMaterial({ color: 0x25c3e3, linewidth: 2.5, dashed: true, dashSize: 5, gapSize: 3 });
  const lines = new LineGeometry();
  const frame = [new Line2(lines, edge), new Line2(lines, dashes)];
  frameScene.add(...frame);

  let selected: Mesh<BufferGeometry> | null = null;
  const size = new Vector2();
  const box = new Box3();
  const corner = new Vector3();
  const beside = new Vector3();
  let framed = 0;

  /** The part of the view the outline can be in, in CSS pixels; the whole view when a corner is behind the camera. */
  const area = (camera: Camera) => {
    let [minX, minY, maxX, maxY] = [1, 1, -1, -1];
    for (let index = 0; index < 8; index++) {
      corner
        .set(index & 1 ? box.max.x : box.min.x, index & 2 ? box.max.y : box.min.y, index & 4 ? box.max.z : box.min.z)
        .project(camera);
      if (corner.z > 1) return { x: 0, y: 0, width: size.x, height: size.y };
      minX = Math.min(minX, corner.x);
      minY = Math.min(minY, corner.y);
      maxX = Math.max(maxX, corner.x);
      maxY = Math.max(maxY, corner.y);
    }
    const x = Math.max(0, ((minX + 1) / 2) * size.x - OUTLINE);
    const y = Math.max(0, ((minY + 1) / 2) * size.y - OUTLINE);
    return {
      x,
      y,
      width: Math.max(0, Math.min(size.x, ((maxX + 1) / 2) * size.x + OUTLINE) - x),
      height: Math.max(0, Math.min(size.y, ((maxY + 1) / 2) * size.y + OUTLINE) - y),
    };
  };

  /** Lays the frame around the footprint, wide enough to show beside the outline at this zoom. */
  const layFrame = (camera: Camera) => {
    box.getCenter(corner);
    beside.setFromMatrixColumn(camera.matrixWorld, 0).add(corner).project(camera);
    corner.project(camera);
    // CSS pixels of one mm across the view, at the object.
    const scale = (Math.abs(beside.x - corner.x) / 2) * size.x;
    const margin = Math.round(Math.max(MARGIN, MARGIN_PIXELS / (scale || 1)) * 2) / 2;
    if (margin === framed) return;
    framed = margin;
    const [left, right] = [box.min.x - margin, box.max.x + margin];
    const [front, back] = [box.min.y - margin, box.max.y + margin];
    lines.setPositions(
      [left, front, right, front, right, back, left, back, left, front].flatMap((value, index, all) =>
        index % 2 ? [] : [value, all[index + 1], 0.3],
      ),
    );
    frame[1].computeLineDistances();
  };

  return {
    /** The object to mark; call again after it moved or changed its shape. */
    set(mesh: Mesh<BufferGeometry> | null): void {
      selected = mesh;
      if (!mesh) return;
      shape.geometry = mesh.geometry;
      shape.position.copy(mesh.position);
      mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox as Box3).translate(mesh.position);
      framed = 0;
    },

    /** Draws over what the renderer just drew. */
    render(renderer: WebGLRenderer, camera: Camera): void {
      if (!selected) return;
      renderer.getSize(size);
      // The mask has one pixel per CSS pixel: enough for an outline, and cheap on a phone.
      const [width, height] = [Math.ceil(size.x), Math.ceil(size.y)];
      if (target.width !== width || target.height !== height) target.setSize(width, height);
      outline.uniforms['texel'].value.set(1 / width, 1 / height);
      edge.resolution.copy(size);
      dashes.resolution.copy(size);
      layFrame(camera);

      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(maskScene, camera);
      renderer.setRenderTarget(null);

      const { x, y, width: wide, height: high } = area(camera);
      renderer.autoClear = false;
      renderer.render(frameScene, camera);
      renderer.setScissor(x, y, wide, high);
      renderer.setScissorTest(true);
      quad.render(renderer);
      renderer.setScissorTest(false);
      renderer.autoClear = true;
    },

    dispose(): void {
      target.dispose();
      maskMaterial.dispose();
      outline.dispose();
      quad.dispose();
      lines.dispose();
      edge.dispose();
      dashes.dispose();
    },
  };
}
