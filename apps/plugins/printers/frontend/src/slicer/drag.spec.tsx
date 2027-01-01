// @vitest-environment jsdom
// An object dragged on the 3D plate, which tells every move of the pointer.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  meshBytes,
  nozzleProfiles,
  plateObject,
  slicerContext,
  slicerProject,
  stubLayout,
  toolField,
} from '../slicer.test-utils';
import { machineView, mount } from '../test-utils';
import { fetchMachineView } from '../api';
import { ProjectEditor } from './ProjectEditor';
import { createPlateScene } from './scene/plateScene';
import { fetchJob, fetchMesh, fetchProfiles, saveFile } from './slicerApi';

vi.mock('./scene/webgl', () => ({ hasWebGl: () => true, isWeakDevice: () => false }));
vi.mock('./scene/plateScene', () => ({ createPlateScene: vi.fn() }));
vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  fetchMachineView: vi.fn(),
}));
vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  fetchProfiles: vi.fn(),
  saveFile: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  stubLayout();
  const scene = { update: vi.fn(), picture: vi.fn(), setInsets: vi.fn(), dispose: vi.fn() };
  vi.mocked(createPlateScene).mockReturnValue(scene);
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(fetchProfiles).mockResolvedValue(nozzleProfiles);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => ({ ...slicerProject, ...patch }));
});
afterEach(cleanup);

it('is taken back drag by drag, not move by move', async () => {
  mount(
    <ProjectEditor
      project={slicerProject}
      context={slicerContext}
      isOwn
      isNewHere={false}
      backTo="/printer-slicer"
      onPrinter={vi.fn()}
    />,
  );
  const x = async () => (await toolField('Position X (mm)')).value;
  const start = await x();
  await waitFor(() => expect(createPlateScene).toHaveBeenCalled());
  const [, , events] = vi.mocked(createPlateScene).mock.lastCall as Parameters<typeof createPlateScene>;
  const drag = (gesture: number, path: number[]) =>
    path.forEach((to) => act(() => events.onChange({ ...plateObject, x: to }, gesture)));
  // Given up: the scene puts the object back where it was.
  drag(0, [45, plateObject.x]);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' }).disabled).toBe(true);
  drag(1, [51, 55, 60]);
  drag(2, [65, 70]);
  expect(await x()).toBe('70');
  const undo = () => fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  undo();
  expect(await x()).toBe('60');
  undo();
  expect(await x()).toBe(start);
});
