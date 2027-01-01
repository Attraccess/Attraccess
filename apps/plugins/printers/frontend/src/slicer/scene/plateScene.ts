// The plate of the editor: the objects in their colours; tap to select, drag to move, handles for the active tool, tap a
// face to lay it flat.
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshLambertMaterial,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import { layFlatRotation, multiplyQuat, placedPositions } from '../../../../shared/slicer/geometry';
import type { BuildVolume, PlateObject, Quat } from '../../../../shared/slicer/types';
import { createHandles, type Handles, type HandleTool } from './handles';
import { createHighlight } from './highlight';
import type { DisplayMesh } from './meshData';
import { shaded } from './shaded';
import { createStage, type Stage } from './stage';

export interface PlateState {
  objects: PlateObject[];
  meshes: ReadonlyMap<string, DisplayMesh>;
  /** Colour per colour state of each object. */
  colors: ReadonlyMap<string, string[]>;
  /** Objects that do not fit. */
  marked: ReadonlySet<string>;
  selected: string | null;
  /** What the selected object is worked on with; with `flat` the next tap on a face turns it onto the plate. */
  tool: PlateTool | null;
}

export type PlateTool = HandleTool | 'flat';

export interface PlateEvents {
  onSelect(id: string | null): void;
  /** `gesture`: the same for all changes of one drag. */
  onChange(object: PlateObject, gesture: number): void;
  onTurn(id: string, by: Quat): void;
  onSize(id: string, factor: number): void;
}

const MARKED = '#d9363e';
const TAP_PIXELS = 6;
/** Whole parts have no lines that show their shape, so a black one is drawn lighter than its print. */
const DARKEST = 0.27;

const tenth = (value: number) => Math.round(value * 10) / 10;

/** A marked object is red all over: red added to a light colour of its own would only look pale pink. */
function mark(material: MeshLambertMaterial, marked: boolean) {
  if (material.vertexColors !== marked) return;
  material.vertexColors = !marked;
  material.color.set(marked ? MARKED : '#ffffff');
  material.needsUpdate = true;
}

export function createPlateScene(host: HTMLElement, volume: BuildVolume, events: PlateEvents) {
  const stage: Stage = createStage(host, volume);
  const highlight = createHighlight();
  stage.setOverlay(highlight.render);
  const shown = new Map<string, Mesh<BufferGeometry, MeshLambertMaterial>>();
  const keys = new Map<string, string>();
  const ray = new Raycaster();
  const bed = new Plane(new Vector3(0, 0, 1), 0);
  let state: PlateState | null = null;
  let gesture = 0;
  /** Made once a tool with handles is chosen. */
  let handles: Handles | null = null;
  let press: {
    x: number;
    y: number;
    id: string | null;
    offset: Vector2 | null;
    /** Where the dragged object stood. */
    from: Vector2 | null;
    moved: boolean;
  } | null = null;
  // Only turning and shifting the view stop while an object is dragged. The controls stay on, so they know of every
  // finger and a second one can still zoom.
  const holdView = (held: boolean) => {
    stage.controls.enableRotate = !held;
    stage.controls.enablePan = !held;
  };

  const showHandles = ({ selected, tool }: PlateState) => {
    const mesh = selected ? shown.get(selected) : undefined;
    if (!mesh || !tool || tool === 'flat') return handles?.hide();
    handles ??= createHandles(stage, {
      onMove: (x, y) => {
        const object = state?.objects.find((item) => item.id === state?.selected);
        if (object) events.onChange({ ...object, x: tenth(x), y: tenth(y) }, gesture);
      },
      onTurn: (by) => state?.selected && events.onTurn(state.selected, by),
      onSize: (factor) => state?.selected && events.onSize(state.selected, factor),
    });
    handles.show(mesh, tool);
  };

  const update = (next: PlateState) => {
    state = next;
    for (const [id, mesh] of shown)
      if (!next.objects.some((object) => object.id === id)) {
        stage.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        shown.delete(id);
        keys.delete(id);
      }
    for (const object of next.objects) {
      const source = next.meshes.get(object.meshId);
      if (!source) continue;
      let mesh = shown.get(object.id);
      if (!mesh) {
        mesh = new Mesh(new BufferGeometry(), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
        mesh.castShadow = true;
        mesh.userData['id'] = object.id;
        shown.set(object.id, mesh);
        stage.scene.add(mesh);
      }
      const colors = next.colors.get(object.id) ?? [];
      // Moving only shifts the mesh; vertices are worked out again when its shape or colours change.
      const key = JSON.stringify([object.meshId, object.rotation, object.scale, colors]);
      if (keys.get(object.id) !== key) {
        keys.set(object.id, key);
        const positions = Float32Array.from(placedPositions(source.positions, { ...object, x: 0, y: 0 }));
        const vertexColors = new Float32Array(positions.length);
        const palette = colors.map((color) => shaded(color, DARKEST));
        for (let t = 0; t < source.states.length; t++) {
          const color = palette[source.states[t]] ?? palette[0];
          for (let corner = 0; corner < 3; corner++) color?.toArray(vertexColors, t * 9 + corner * 3);
        }
        mesh.geometry.dispose();
        mesh.geometry = new BufferGeometry();
        mesh.geometry.setAttribute('position', new BufferAttribute(positions, 3));
        mesh.geometry.setAttribute('color', new BufferAttribute(vertexColors, 3));
        mesh.geometry.computeVertexNormals();
      }
      mesh.position.set(object.x, object.y, 0);
      mark(mesh.material, next.marked.has(object.id));
    }
    highlight.set((next.selected && shown.get(next.selected)) || null);
    showHandles(next);
    stage.draw();
  };

  const pointOf = (event: PointerEvent) => {
    const box = stage.canvas.getBoundingClientRect();
    return new Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1,
    );
  };
  const aim = (event: PointerEvent) => ray.setFromCamera(pointOf(event), stage.camera);

  const down = (event: PointerEvent) => {
    if (!event.isPrimary) {
      // A second finger zooms instead: the object goes back to where the drag began.
      const object = press?.moved && press.offset ? state?.objects.find((item) => item.id === press?.id) : null;
      if (object && press?.from) events.onChange({ ...object, x: press.from.x, y: press.from.y }, gesture);
      press = null;
      holdView(false);
      return;
    }
    gesture += 1;
    const at = pointOf(event);
    // The handles take it from here.
    if (handles?.isAt(at.x, at.y)) {
      press = null;
      stage.controls.enabled = false;
      return;
    }
    aim(event);
    const hit = ray.intersectObjects([...shown.values()])[0];
    const id = (hit?.object.userData['id'] as string) ?? null;
    let offset: Vector2 | null = null;
    let from: Vector2 | null = null;
    // Only the selected object is dragged, so the view can still be turned across the others.
    if (event.button === 0 && id && id === state?.selected && state.tool !== 'flat') {
      const object = state.objects.find((item) => item.id === id);
      const at = ray.ray.intersectPlane(bed, new Vector3());
      if (object && at) {
        offset = new Vector2(object.x - at.x, object.y - at.y);
        from = new Vector2(object.x, object.y);
      }
    }
    holdView(!!offset);
    press = { x: event.clientX, y: event.clientY, id, offset, from, moved: false };
  };

  const move = (event: PointerEvent) => {
    if (!press || !event.isPrimary) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_PIXELS) press.moved = true;
    if (!press.offset || !press.moved) return;
    const object = state?.objects.find((item) => item.id === press?.id);
    aim(event);
    const at = ray.ray.intersectPlane(bed, new Vector3());
    if (object && at)
      events.onChange({ ...object, x: tenth(at.x + press.offset.x), y: tenth(at.y + press.offset.y) }, gesture);
  };

  const up = (event: PointerEvent) => {
    holdView(false);
    // Also when a handle was only tapped.
    stage.controls.enabled = true;
    if (!press || !event.isPrimary) return;
    if (!press.moved && state) {
      aim(event);
      const hit = ray.intersectObjects([...shown.values()])[0];
      const object = state.objects.find((item) => item.id === press?.id);
      if (state.tool === 'flat' && hit?.face && object) {
        const { x, y, z } = hit.face.normal;
        const rotation = multiplyQuat(layFlatRotation([x, y, z]), object.rotation);
        events.onChange({ ...object, rotation }, gesture);
      }
      events.onSelect(press.id);
    }
    press = null;
  };

  const cancel = (event: PointerEvent) => {
    handles?.release();
    up(event);
  };

  // Captured, so turning the view is switched off before the controls see a drag of an object.
  stage.canvas.addEventListener('pointerdown', down, true);
  stage.canvas.addEventListener('pointermove', move);
  stage.canvas.addEventListener('pointerup', up);
  stage.canvas.addEventListener('pointercancel', cancel);

  const dispose = () => {
    handles?.dispose();
    highlight.dispose();
    stage.dispose();
  };
  const picture = () => (handles ? handles.without(() => stage.picture()) : stage.picture());
  return { update, picture, setInsets: stage.setInsets, dispose };
}
