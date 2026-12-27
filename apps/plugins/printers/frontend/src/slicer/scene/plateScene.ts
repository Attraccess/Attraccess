// The plate of the editor: the objects in their colours; tap to select, drag to move, tap a face to lay it flat.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshLambertMaterial,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import { layFlatRotation, multiplyQuat, placedPositions } from '../../../../shared/slicer/geometry';
import type { BuildVolume, PlateObject } from '../../../../shared/slicer/types';
import { createHighlight } from './highlight';
import type { DisplayMesh } from './meshData';
import { createStage, type Stage } from './stage';

export interface PlateState {
  objects: PlateObject[];
  meshes: ReadonlyMap<string, DisplayMesh>;
  /** Colour per colour state of each object. */
  colors: ReadonlyMap<string, string[]>;
  /** Objects that do not fit. */
  marked: ReadonlySet<string>;
  selected: string | null;
  /** The next tap on a face turns it onto the plate. */
  layFlat: boolean;
}

export interface PlateEvents {
  onSelect(id: string | null): void;
  onChange(object: PlateObject): void;
}

const MARKED = '#d9363e';
const TAP_PIXELS = 6;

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
        const palette = colors.map((color) => new Color(color));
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
    stage.draw();
  };

  const aim = (event: PointerEvent) => {
    const box = stage.canvas.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1),
      stage.camera,
    );
  };

  const down = (event: PointerEvent) => {
    if (!event.isPrimary) {
      // A second finger zooms instead: the object goes back to where the drag began.
      const object = press?.moved && press.offset ? state?.objects.find((item) => item.id === press?.id) : null;
      if (object && press?.from) events.onChange({ ...object, x: press.from.x, y: press.from.y });
      press = null;
      holdView(false);
      return;
    }
    aim(event);
    const hit = ray.intersectObjects([...shown.values()])[0];
    const id = (hit?.object.userData['id'] as string) ?? null;
    let offset: Vector2 | null = null;
    let from: Vector2 | null = null;
    // Only the selected object is dragged, so the view can still be turned across the others.
    if (event.button === 0 && id && id === state?.selected && !state.layFlat) {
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
      events.onChange({
        ...object,
        x: Math.round((at.x + press.offset.x) * 10) / 10,
        y: Math.round((at.y + press.offset.y) * 10) / 10,
      });
  };

  const up = (event: PointerEvent) => {
    holdView(false);
    if (!press || !event.isPrimary) return;
    if (!press.moved && state) {
      aim(event);
      const hit = ray.intersectObjects([...shown.values()])[0];
      const object = state.objects.find((item) => item.id === press?.id);
      if (state.layFlat && hit?.face && object) {
        const { x, y, z } = hit.face.normal;
        events.onChange({ ...object, rotation: multiplyQuat(layFlatRotation([x, y, z]), object.rotation) });
      }
      events.onSelect(press.id);
    }
    press = null;
  };

  // Captured, so turning the view is switched off before the controls see a drag of an object.
  stage.canvas.addEventListener('pointerdown', down, true);
  stage.canvas.addEventListener('pointermove', move);
  stage.canvas.addEventListener('pointerup', up);
  stage.canvas.addEventListener('pointercancel', up);

  const dispose = () => {
    highlight.dispose();
    stage.dispose();
  };
  return { update, picture: () => stage.picture(), dispose };
}
