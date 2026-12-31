// The camera, light and bed both 3D views share. Draws only when something changed.
import {
  AmbientLight,
  type Box3,
  DirectionalLight,
  MathUtils,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { rectOf } from '../../../../shared/slicer/geometry';
import type { BuildVolume } from '../../../../shared/slicer/types';
import { createBed } from './bed';
import { pictureOf } from './picture';

/** What floats over the view at each side, in CSS pixels: the plate is shown in the middle of the rest. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Stage {
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  canvas: HTMLCanvasElement;
  draw(): void;
  /** Draws on top of every frame; not part of the picture. */
  setOverlay(overlay: (renderer: WebGLRenderer, camera: PerspectiveCamera) => void): void;
  setInsets(insets: Insets): void;
  /** Turns the view to a part of the plate and fills it with that. */
  lookAt(box: Box3): void;
  /** A small PNG of what the view shows now. */
  picture(): Promise<Blob | null>;
  dispose(): void;
}

/** Radius in mm; a tiny part is not blown up to a view without any plate around it. */
const SMALLEST_VIEW = 20;

/** In sizes of the bed; further away the plate would be a dot, and at last behind what the camera sees. */
const FARTHEST_VIEW = 8;

const isDarkPage = () => document.documentElement.classList.contains('dark');

export function createStage(host: HTMLElement, volume: BuildVolume): Stage {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  host.replaceChildren(renderer.domElement);
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.style.display = 'block';
  // The canvas follows its box and never dictates the width of the page, or it could not become narrower again.
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  const scene = new Scene();
  const base = createBed(volume);
  const bed = rectOf(volume.bed);
  const size = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY);
  const centre: [number, number] = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2];

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const light = new DirectionalLight(0xffffff, 1.9);
  light.position.set(centre[0] - size * 0.5, centre[1] - size * 0.8, size * 1.6);
  light.target.position.set(centre[0], centre[1], 0);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.radius = 6;
  light.shadow.normalBias = 0.5;
  Object.assign(light.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: size * 5 });
  const fill = new DirectionalLight(0xffffff, 0.5);
  fill.position.set(2, 1.2, 1);
  scene.add(new AmbientLight(0xffffff, 1.2), light, light.target, fill, base.group);

  const camera = new PerspectiveCamera(40, 1, 1, size * 20);
  camera.up.set(0, 0, 1);
  camera.position.set(centre[0] - size * 0.4, centre[1] - size * 1.25, size * 1.15);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(centre[0], centre[1], 0);
  controls.maxDistance = size * FARTHEST_VIEW;
  controls.update();

  // How much further away than usual the camera stands, so that the whole plate fits a narrow view.
  let fit = 1;
  let frame = 0;
  let over: ((renderer: WebGLRenderer, camera: PerspectiveCamera) => void) | null = null;
  const draw = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      // From far away what lies on each other within the bed would flicker or vanish with a plane this near.
      const near = Math.max(1, camera.position.distanceTo(controls.target) / 50);
      if (near !== camera.near) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
      over?.(renderer, camera);
    });
  };
  controls.addEventListener('change', draw);
  const paint = () => {
    base.paint(isDarkPage());
    draw();
  };
  const theme = new MutationObserver(paint);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  let insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  const resize = () => {
    const { clientWidth, clientHeight } = host;
    if (!clientWidth || !clientHeight) return;
    // The window may have moved to another screen since.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    // Something always stays free, also when a small window is covered nearly whole.
    const freeWidth = Math.max(clientWidth - insets.left - insets.right, clientWidth / 4);
    const freeHeight = Math.max(clientHeight - insets.top - insets.bottom, clientHeight / 4);
    const [x, y] = [(insets.right - insets.left) / 2, (insets.bottom - insets.top) / 2];
    camera.setViewOffset(clientWidth, clientHeight, x, y, clientWidth, clientHeight);
    // By the change only, so the person's own zoom stays.
    const next = Math.max(clientHeight / freeHeight, (1.15 * clientHeight) / freeWidth);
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
  paint();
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
    setInsets(next) {
      insets = next;
      resize();
    },
    lookAt(box) {
      const radius = Math.max(box.getSize(new Vector3()).length() / 2, SMALLEST_VIEW);
      const distance = (1.05 * radius) / Math.sin(MathUtils.degToRad(camera.fov / 2));
      const direction = camera.position.clone().sub(controls.target).normalize();
      box.getCenter(controls.target);
      camera.position.copy(controls.target).addScaledVector(direction, distance * fit);
      controls.update();
      draw();
    },
    picture() {
      // Without its context it would be an empty picture.
      if (renderer.getContext().isContextLost()) return Promise.resolve(null);
      // Rendered again right before reading: the buffer is cleared after every frame.
      // Without the room for what floats over the view.
      camera.clearViewOffset();
      renderer.render(scene, camera);
      const taken = pictureOf(renderer.domElement);
      // With what lies on top again.
      resize();
      return taken;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      theme.disconnect();
      base.dispose();
      window.removeEventListener('resize', resize);
      renderer.domElement.removeEventListener('webglcontextrestored', draw);
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      host.replaceChildren();
    },
  };
}
