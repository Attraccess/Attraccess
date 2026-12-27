// The camera, light and bed both 3D views share. Draws only when something changed.
import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  LineBasicMaterial,
  LineSegments,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { rectOf } from '../../../../shared/slicer/geometry';
import type { BuildVolume } from '../../../../shared/slicer/types';
import { pictureOf } from './picture';

export interface Stage {
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  canvas: HTMLCanvasElement;
  draw(): void;
  /** Draws on top of every frame; not part of the picture. */
  setOverlay(overlay: (renderer: WebGLRenderer, camera: PerspectiveCamera) => void): void;
  /** A small PNG of what the view shows now. */
  picture(): Promise<Blob | null>;
  dispose(): void;
}

function bedLines(volume: BuildVolume): LineSegments {
  const bed = rectOf(volume.bed);
  const points: number[] = [];
  for (let x = bed.minX; x <= bed.maxX + 0.01; x += 20) points.push(x, bed.minY, 0, x, bed.maxY, 0);
  for (let y = bed.minY; y <= bed.maxY + 0.01; y += 20) points.push(bed.minX, y, 0, bed.maxX, y, 0);
  for (const area of [volume.bed, ...volume.excluded])
    area.forEach(([x, y], index) => {
      const [nx, ny] = area[(index + 1) % area.length];
      points.push(x, y, 0, nx, ny, 0);
    });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  // The grid lies under everything and hides nothing: drawn last and into no depth, the frame of a selection, which
  // lies just above it, is not nicked where grid lines cross it.
  const lines = new LineSegments(geometry, new LineBasicMaterial({ color: new Color('#8a919c'), depthWrite: false }));
  lines.renderOrder = 1;
  return lines;
}

export function createStage(host: HTMLElement, volume: BuildVolume): Stage {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  host.replaceChildren(renderer.domElement);
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.style.display = 'block';
  // The canvas follows its box and never dictates the width of the page, or it could not become narrower again.
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  const scene = new Scene();
  const light = new DirectionalLight(0xffffff, 1.6);
  light.position.set(-1, -2, 3);
  scene.add(new AmbientLight(0xffffff, 1.4), light, bedLines(volume));

  const bed = rectOf(volume.bed);
  const size = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY);
  const camera = new PerspectiveCamera(40, 1, 1, size * 20);
  camera.up.set(0, 0, 1);
  const centre: [number, number] = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2];
  camera.position.set(centre[0], centre[1] - size * 1.45, size * 1.15);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(centre[0], centre[1], 0);
  controls.update();

  // How much further away than usual the camera stands, so that the whole plate fits a narrow view.
  let fit = 1;
  let frame = 0;
  let over: ((renderer: WebGLRenderer, camera: PerspectiveCamera) => void) | null = null;
  const draw = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
      over?.(renderer, camera);
    });
  };
  controls.addEventListener('change', draw);
  const resize = () => {
    const { clientWidth, clientHeight } = host;
    if (!clientWidth || !clientHeight) return;
    // The window may have moved to another screen since.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    // By the change only, so the person's own zoom stays.
    const next = Math.max(1, 1.15 / camera.aspect);
    camera.position
      .sub(controls.target)
      .multiplyScalar(next / fit)
      .add(controls.target);
    fit = next;
    controls.update();
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  // Zooming the page or another screen changes the pixels but not always the size of the box.
  window.addEventListener('resize', resize);
  // After three.js has built everything anew: it does not draw by itself then.
  renderer.domElement.addEventListener('webglcontextrestored', draw);
  resize();

  return {
    scene,
    camera,
    controls,
    canvas: renderer.domElement,
    draw,
    setOverlay(overlay) {
      over = overlay;
      draw();
    },
    picture() {
      // Without its context it would be an empty picture.
      if (renderer.getContext().isContextLost()) return Promise.resolve(null);
      // Rendered again right before reading: the buffer is cleared after every frame.
      renderer.render(scene, camera);
      const taken = pictureOf(renderer.domElement);
      // With what lies on top again.
      draw();
      return taken;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      renderer.domElement.removeEventListener('webglcontextrestored', draw);
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      host.replaceChildren();
    },
  };
}
