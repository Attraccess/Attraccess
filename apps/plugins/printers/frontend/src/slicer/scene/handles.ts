// Handles on the selected object for the active tool: arrows to move it, rings to turn it, cubes to size it. Used by
// plateScene.
import { Object3D, Quaternion, Vector3, type BufferGeometry, type Mesh } from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Quat } from '../../../../shared/slicer/types';
import type { Stage } from './stage';

export type HandleTool = 'move' | 'rotate' | 'size';

export interface HandleEvents {
  /** Told while it is dragged. */
  onMove(x: number, y: number): void;
  /** Told once at the end, as what is added to how it stands. */
  onTurn(by: Quat): void;
  onSize(factor: number): void;
}

const MODES = { move: 'translate', rotate: 'rotate', size: 'scale' } as const;
const TURN_STEP = (5 * Math.PI) / 180;
const SMALLEST = 0.01;
const corner = new Vector3();

/** How far down the turned shape reaches below its middle; by its box, so at most a little too far. */
function depthBelow({ boundingBox }: BufferGeometry, height: number, turn: Quaternion): number {
  if (!boundingBox) return height / 2;
  const { min, max } = boundingBox;
  let lowest = Infinity;
  for (let index = 0; index < 8; index++) {
    corner.set(index & 1 ? min.x : max.x, index & 2 ? min.y : max.y, (index & 4 ? min.z : max.z) - height / 2);
    lowest = Math.min(lowest, corner.applyQuaternion(turn).z);
  }
  return -lowest;
}

export function createHandles({ camera, canvas, scene, controls, draw }: Stage, events: HandleEvents) {
  const handles = new TransformControls(camera, canvas);
  const helper = handles.getHelper();
  const held = new Object3D();
  scene.add(held, helper);
  handles.setRotationSnap(TURN_STEP);
  handles.setSize(0.8);
  let mesh: Mesh | null = null;
  let height = 0;

  const rest = () => {
    if (!mesh) return;
    // Once per shape, which comes as another geometry: this runs for every move of the part.
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    height = mesh.geometry.boundingBox?.max.z ?? 0;
    held.position.set(mesh.position.x, mesh.position.y, height / 2);
    held.quaternion.identity();
    held.scale.set(1, 1, 1);
    mesh.position.z = 0;
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
  };

  const onChange = () => {
    if (!mesh) return;
    if (handles.mode === 'translate') return events.onMove(held.position.x, held.position.y);
    if (handles.mode === 'rotate') {
      const middle = new Vector3(0, 0, height / 2).applyQuaternion(held.quaternion);
      const lift = depthBelow(mesh.geometry, height, held.quaternion);
      mesh.quaternion.copy(held.quaternion);
      mesh.position.set(held.position.x - middle.x, held.position.y - middle.y, lift - middle.z);
      return;
    }
    // Whichever cube is pulled, the shape stays: all sides follow the one that changed most.
    const factor = held.scale
      .toArray()
      .reduce((most, value) => (Math.abs(value - 1) > Math.abs(most - 1) ? value : most));
    held.scale.setScalar(Math.max(factor, SMALLEST));
    mesh.scale.copy(held.scale);
  };

  const onHold = ({ value }: { value: unknown }) => {
    controls.enabled = !value;
    if (value || !mesh) return;
    const { x, y, z, w } = held.quaternion;
    const factor = held.scale.x;
    const { mode } = handles;
    // Before it is told: the object is drawn anew as it stands then.
    if (mode !== 'translate') rest();
    if (mode === 'rotate' && Math.abs(w) < 1 - 1e-9) events.onTurn([x, y, z, w]);
    if (mode === 'scale' && factor !== 1) events.onSize(factor);
  };

  handles.addEventListener('change', draw);
  handles.addEventListener('objectChange', onChange);
  handles.addEventListener('dragging-changed', onHold);

  return {
    /** Shows the handles of `tool` on an object as it stands now. */
    show(next: Mesh, tool: HandleTool) {
      mesh = next;
      handles.setMode(MODES[tool]);
      handles.showZ = tool !== 'move';
      if (!handles.dragging) rest();
      handles.attach(held);
    },
    hide() {
      mesh = null;
      handles.detach();
    },
    /** Whether a press at this place, from -1 to 1 on both axes, takes hold of a handle. */
    isAt(x: number, y: number): boolean {
      if (!mesh) return false;
      // A finger was nowhere before it came down.
      handles.pointerHover({ x, y, button: -1 } as never);
      return handles.axis !== null;
    },
    /** Ends a drag the system took away: the handles themselves only know of a finger that is lifted. */
    release() {
      handles.pointerUp(null);
    },
    /** Leaves the handles out of what `draws` draws. */
    without<T>(draws: () => T): T {
      const { visible } = helper;
      helper.visible = false;
      const result = draws();
      helper.visible = visible;
      return result;
    },
    dispose() {
      handles.detach();
      handles.dispose();
      helper.removeFromParent();
      held.removeFromParent();
    },
  };
}

export type Handles = ReturnType<typeof createHandles>;
