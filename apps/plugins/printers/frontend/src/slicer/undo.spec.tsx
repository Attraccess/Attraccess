// @vitest-environment jsdom
// Taking back what was done to a file, in the editor: each step once, saved as any other change.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  meshBytes,
  nozzleProfiles,
  pickTool,
  slicerContext,
  slicerProject,
  stubLayout,
  toolField,
} from '../slicer.test-utils';
import { machineView, mount } from '../test-utils';
import { fetchMachineView } from '../api';
import { ProjectEditor } from './ProjectEditor';
import { fetchJob, fetchMesh, fetchProfiles, saveFile } from './slicerApi';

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
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(fetchProfiles).mockResolvedValue(nozzleProfiles);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => ({ ...slicerProject, ...patch }));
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
});
afterEach(cleanup);

const stored = () => vi.mocked(saveFile).mock.lastCall?.[2].objects;
const press = (more: object = {}, target: Element | Window = window) =>
  fireEvent.keyDown(target, { key: 'z', metaKey: true, ...more });
const moveTo = async (x: string) => {
  const input = await toolField('Position X (mm)');
  fireEvent.change(input, { target: { value: x } });
  fireEvent.blur(input);
};
const isOff = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name }).disabled;

it('goes back a step per key press and forward again, and saves it', async () => {
  await moveTo('60');
  await moveTo('70');
  await waitFor(() => expect(stored()?.[0].x).toBe(70));
  press();
  await waitFor(() => expect(stored()?.[0].x).toBe(60));
  press();
  await waitFor(() => expect(stored()?.[0].x).toBe(slicerProject.objects[0].x));
  expect(isOff('Undo')).toBe(true);
  press({ shiftKey: true });
  press({ shiftKey: true, metaKey: false, ctrlKey: true });
  await waitFor(() => expect(stored()?.[0].x).toBe(70));
  expect(isOff('Redo')).toBe(true);
});

it('leaves the keys to a text field that has the focus', async () => {
  await moveTo('60');
  await waitFor(() => expect(stored()?.[0].x).toBe(60));
  press({}, await toolField('Position X (mm)'));
  expect(isOff('Undo')).toBe(false);
  expect((await toolField('Position X (mm)')).value).toBe('60');
});

it('takes the keys also while a switch has the focus', async () => {
  await moveTo('60');
  await waitFor(() => expect(stored()?.[0].x).toBe(60));
  press({}, screen.getAllByRole('switch')[0]);
  await waitFor(() => expect(stored()?.[0].x).toBe(slicerProject.objects[0].x));
});

it('counts a number that was only typed again as no step', async () => {
  await moveTo('60');
  await moveTo('70');
  await pickTool('Undo');
  await moveTo('60');
  // What was taken back can still be done again.
  expect(isOff('Redo')).toBe(false);
  press();
  await waitFor(() => expect(stored()?.[0].x).toBe(slicerProject.objects[0].x));
  expect(isOff('Undo')).toBe(true);
});

it('brings a copy that was taken back again', async () => {
  await pickTool('Copy');
  await waitFor(() => expect(stored()).toHaveLength(2));
  await pickTool('Undo');
  await waitFor(() => expect(stored()).toHaveLength(1));
  await pickTool('Redo');
  await waitFor(() => expect(stored()).toHaveLength(2));
});

it('hands the focus to the other one when nothing is left to undo or redo', async () => {
  await moveTo('60');
  await pickTool('Undo');
  await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Redo'));
  await pickTool('Redo');
  await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Undo'));
});

it.each(['Escape', 'the button'])('closes the numbers of a tool with %s and goes back to its button', async (how) => {
  const input = await toolField('Position X (mm)');
  if (how === 'Escape') fireEvent.keyDown(input, { key: 'Escape' });
  else fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('textbox', { name: 'Position X (mm)' })).toBeNull();
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Move');
});
