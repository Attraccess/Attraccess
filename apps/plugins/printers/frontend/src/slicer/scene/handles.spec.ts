// @vitest-environment jsdom
// The handles on the selected object: what is told while they are dragged and once they are let go.
import { BoxGeometry, type Object3D, Mesh, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import type { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { expect, it, vi } from 'vitest';
import { createHandles, type HandleTool } from './handles';

/** A block of 20 x 20 x 10 mm that stands on the plate at 30, 40, with the handles of `tool` on it. */
function held(tool: HandleTool) {
  const scene = new Scene();
  const controls = { enabled: true };
  const stage = {
    scene,
    camera: new PerspectiveCamera(),
    canvas: document.createElement('canvas'),
    controls,
    draw: vi.fn(),
  };
  const events = { onMove: vi.fn(), onTurn: vi.fn(), onSize: vi.fn() };
  const handles = createHandles(stage as never, events);
  const [target, helper] = scene.children as [Object3D, Object3D & { controls: TransformControls }];
  const mesh = new Mesh(new BoxGeometry(20, 20, 10).translate(0, 0, 5));
  mesh.position.set(30, 40, 0);
  handles.show(mesh, tool);
  const tell = (event: object) => helper.controls.dispatchEvent(event as never);
  return {
    handles,
    events,
    controls,
    mesh,
    target,
    helper,
    drag: () => tell({ type: 'objectChange' }),
    hold: (value: boolean) => tell({ type: 'dragging-changed', value }),
  };
}

it('tells where an object is moved to, and lets the view rest meanwhile', () => {
  const { events, controls, target, drag, hold } = held('move');
  hold(true);
  expect(controls.enabled).toBe(false);
  target.position.set(50, 60, 5);
  drag();
  expect(events.onMove).toHaveBeenLastCalledWith(50, 60);
  hold(false);
  expect(controls.enabled).toBe(true);
  expect(events.onTurn).not.toHaveBeenCalled();
  expect(events.onSize).not.toHaveBeenCalled();
});

it('keeps a turned object on the plate and tells the turn once, at the end', () => {
  const { events, mesh, target, drag, hold } = held('rotate');
  hold(true);
  const quarter = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  target.quaternion.copy(quarter);
  drag();
  mesh.updateMatrixWorld();
  const { min, max } = mesh.geometry.boundingBox ?? { min: new Vector3(), max: new Vector3() };
  const lowest = Math.min(...[min.y, max.y].map((y) => new Vector3(0, y, 0).applyMatrix4(mesh.matrixWorld).z));
  expect(lowest).toBeCloseTo(0, 5);
  expect(events.onTurn).not.toHaveBeenCalled();
  hold(false);
  const [turn] = events.onTurn.mock.calls[0] as [number[]];
  quarter.toArray().forEach((value, at) => expect(turn[at]).toBeCloseTo(value, 9));
  // Drawn anew from the turned model.
  expect(mesh.quaternion.w).toBe(1);
});

it('sizes all sides by the one that was pulled, never to nothing', () => {
  const { events, mesh, target, drag, hold } = held('size');
  hold(true);
  target.scale.set(1, 1.5, 1);
  drag();
  expect(mesh.scale.toArray()).toEqual([1.5, 1.5, 1.5]);
  hold(false);
  expect(events.onSize).toHaveBeenLastCalledWith(1.5);
  hold(true);
  target.scale.set(-3, 1, 1);
  drag();
  hold(false);
  expect(events.onSize).toHaveBeenLastCalledWith(0.01);
});

it('tells nothing when a handle is let go where it was', () => {
  for (const tool of ['rotate', 'size'] as const) {
    const { events, hold } = held(tool);
    hold(true);
    hold(false);
    expect([events.onTurn, events.onSize].flatMap((event) => event.mock.calls)).toEqual([]);
  }
});

it('stays out of the picture, and lets go of an object that is no longer selected', () => {
  const { handles, events, helper, drag, hold } = held('move');
  expect(helper.visible).toBe(true);
  expect(handles.without(() => helper.visible)).toBe(false);
  expect(helper.visible).toBe(true);
  handles.hide();
  drag();
  hold(false);
  expect(events.onMove).not.toHaveBeenCalled();
  expect(handles.isAt(0, 0)).toBe(false);
});
