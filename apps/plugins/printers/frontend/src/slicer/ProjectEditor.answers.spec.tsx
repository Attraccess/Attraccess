// @vitest-environment jsdom
// A request whose answer gets lost may have reached the server all the same: the editor must neither take its own change
// for another tab's, nor replace what another tab stored.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCurrent, revisionOf } from '../../../shared/slicer/revision';
import type { MeshInfo, PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { fetchMachineView, PrintersApiError } from '../api';
import { doneJob, meshBytes, plateObject, slicerContext, slicerProject } from '../slicer.test-utils';
import { machineView, mount } from '../test-utils';
import { ProjectEditor } from './ProjectEditor';
import {
  addModel,
  cancelJob,
  fetchFileOn,
  fetchJob,
  fetchMesh,
  fetchStandings,
  saveFile,
  sliceFile,
} from './slicerApi';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  fetchMachineView: vi.fn(),
}));
vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  addModel: vi.fn(),
  cancelJob: vi.fn(),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  fetchFileOn: vi.fn(),
  fetchStandings: vi.fn(),
  saveFile: vi.fn(),
  sliceFile: vi.fn(),
}));

/** What the server holds of the file on the printer, with the rules it takes changes by. */
let server: { meshes: MeshInfo[]; objects: PlateObject[]; choices: SliceChoices; isNew: boolean };
/** The next answers that get lost after the server has done what was asked. */
let lose = 0;
let offline = false;

const revision = () => revisionOf(server.objects, server.choices, server.isNew);
const view = (): ProjectView => ({ ...slicerProject, ...server, revision: revision() });
const noAnswer = () => new TypeError('Failed to fetch');
const answer = <T,>(value: T): T => {
  if (lose > 0) {
    lose -= 1;
    throw noAnswer();
  }
  return value;
};
const lid = (): { mesh: MeshInfo; object: PlateObject } => ({
  mesh: { ...slicerProject.meshes[0], id: 'm2', name: 'lid' },
  object: { ...plateObject, id: 'o3', meshId: 'm2', name: 'lid', x: 150 },
});
/** The model arrives at the server, which keeps it with the plate as it is. */
const arrive = () => {
  const before = revision();
  const { mesh, object } = lid();
  server = { ...server, meshes: [...server.meshes, mesh], objects: [...server.objects, object], isNew: false };
  return { ...view(), before };
};

beforeEach(() => {
  vi.resetAllMocks();
  server = { meshes: slicerProject.meshes, objects: [plateObject], choices: slicerProject.choices, isNew: false };
  lose = 0;
  offline = false;
  Element.prototype.getAnimations = () => [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchMachineView).mockResolvedValue(machineView);
  vi.mocked(fetchStandings).mockResolvedValue([]);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(fetchFileOn).mockImplementation(async () => {
    if (offline) throw noAnswer();
    return view();
  });
  vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => {
    if (offline) throw noAnswer();
    const from = [patch.revision ?? '', ...(patch.maybe ?? [])];
    // The server's own limit.
    if ((patch.maybe ?? []).length > 8) throw new PrintersApiError('Too many.', 400);
    if (!isCurrent(revision(), server.isNew, from)) throw new PrintersApiError('', 409, 'project_changed');
    server = { ...server, objects: patch.objects ?? [], choices: patch.choices as SliceChoices, isNew: false };
    return answer(view());
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const editor = (patch: Partial<ProjectView> = {}, onPrinter = vi.fn()) =>
  mount(
    <ProjectEditor
      project={{ ...view(), ...patch }}
      context={slicerContext}
      isOwn
      isNewHere={false}
      onPrinter={onPrinter}
    />,
  );
const field = (name: string) => screen.findByRole('textbox', { name }) as Promise<HTMLInputElement>;
const move = async (value: number) => {
  const input = await field('Position X (mm)');
  fireEvent.change(input, { target: { value: String(value) } });
  fireEvent.blur(input);
};
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const elsewhere = () => screen.queryByText('Changed elsewhere');
const notSaved = () => screen.queryByText('Your last change is not saved.');
const upload = (name: string) =>
  fireEvent.change(document.querySelector('[data-cy=printers-model-input]') as HTMLInputElement, {
    target: { files: [new File(['x'], name)] },
  });
const positions = () => server.objects.map(({ name, x }) => [name, x]);
/** The error dialog of an upload covers the editor until it is closed. */
const dismiss = async () => {
  expect(await screen.findByText('The file was not uploaded')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
};

describe('a save whose answer got lost', () => {
  const lostThenOffline = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    editor();
    await field('Position X (mm)');
    lose = 1;
    await move(70);
    await pass(800);
    expect(server.objects[0].x).toBe(70);
    offline = true;
    // Many edits and many retries: far more than a handful of revisions.
    for (let x = 71; x <= 90; x++) {
      await move(x);
      await pass(4_000);
    }
    await pass(60_000);
    expect(notSaved()).toBeTruthy();
  };

  it('keeps every later edit, however long the connection stays away', async () => {
    await lostThenOffline();
    offline = false;
    await pass(31_000);
    expect(server.objects[0].x).toBe(90);
    expect(elsewhere()).toBeNull();
    expect(notSaved()).toBeNull();
    // And it goes on saving.
    await move(95);
    await pass(800);
    expect(server.objects[0].x).toBe(95);
    expect(elsewhere()).toBeNull();
  });

  it('still replaces nothing that another tab stored meanwhile', async () => {
    await lostThenOffline();
    server.objects = [{ ...server.objects[0], x: 33 }];
    offline = false;
    await pass(31_000);
    expect(elsewhere()).toBeTruthy();
    expect(server.objects[0].x).toBe(33);
  });

  it('asks again when the plate cannot be read right away', async () => {
    await lostThenOffline();
    offline = false;
    vi.mocked(fetchFileOn).mockRejectedValueOnce(noAnswer());
    await pass(62_000);
    expect(server.objects[0].x).toBe(90);
    expect(elsewhere()).toBeNull();
  });
});

describe('a model whose upload got no answer', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('is taken over when it arrived, and later changes are saved', async () => {
    vi.mocked(addModel).mockImplementation(async () => {
      arrive();
      throw new PrintersApiError('Request failed (HTTP 504).', 504);
    });
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    expect(await screen.findByRole('option', { name: 'lid' })).toBeTruthy();
    expect(screen.queryByText('The file was not uploaded')).toBeNull();
    await pass(800);
    await move(70);
    await pass(800);
    expect(elsewhere()).toBeNull();
    expect(positions()).toEqual([
      ['bracket', 40],
      ['lid', 70],
    ]);
  });

  it('says so when it did not arrive, and goes on saving', async () => {
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
    await move(70);
    await pass(800);
    expect(positions()).toEqual([['bracket', 70]]);
    expect(elsewhere()).toBeNull();
  });

  it('is taken over by the next save when it arrives late', async () => {
    vi.mocked(addModel).mockRejectedValue(new PrintersApiError('Request failed (HTTP 504).', 504));
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
    arrive();
    await move(70);
    await pass(800);
    expect(await screen.findByRole('option', { name: 'lid' })).toBeTruthy();
    expect(elsewhere()).toBeNull();
    expect(positions()).toEqual([
      ['bracket', 70],
      ['lid', 150],
    ]);
  });

  it('takes over no model of another file, which another tab added', async () => {
    vi.mocked(addModel).mockImplementation(async () => {
      arrive();
      throw noAnswer();
    });
    editor();
    await field('Position X (mm)');
    upload('hinge.stl');
    await dismiss();
    await move(70);
    await pass(800);
    expect(elsewhere()).toBeTruthy();
    expect(positions()).toEqual([
      ['bracket', 40],
      ['lid', 150],
    ]);
  });
});

describe('a slice whose answer got lost', () => {
  const queued = { ...doneJob, id: 4, state: 'waiting' as const, stats: null };

  it('shows the slice that is queued all the same', async () => {
    vi.mocked(sliceFile).mockImplementation(async () => {
      vi.mocked(fetchJob).mockResolvedValue({ ...queued, revision: revision() });
      throw noAnswer();
    });
    editor();
    await field('Position X (mm)');
    fireEvent.click(await screen.findByRole('button', { name: /^Slice for/ }));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that there was no answer when nothing is queued', async () => {
    vi.mocked(sliceFile).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    fireEvent.click(await screen.findByRole('button', { name: /^Slice for/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/server|connection|reach/i);
  });

  it('says nothing about a cancel that arrived', async () => {
    vi.mocked(fetchJob).mockResolvedValue({ ...queued, revision: revision() });
    vi.mocked(cancelJob).mockImplementation(async () => {
      vi.mocked(fetchJob).mockResolvedValue({ ...queued, state: 'cancelled', revision: revision() });
      throw noAnswer();
    });
    editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: /^Slice/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a printer nothing is stored for yet', () => {
  beforeEach(() => {
    server.isNew = true;
    vi.mocked(sliceFile).mockImplementation(async (_file, _printer, from) => {
      expect(from).toBe(revision());
      return { ...doneJob, state: 'waiting', stats: null, revision: revision() };
    });
  });

  it('stores what is shown before it slices it', async () => {
    editor();
    await field('Position X (mm)');
    // Another printer's plate moved what the server would take for this one.
    server.objects = [{ ...plateObject, x: 120 }];
    fireEvent.click(await screen.findByRole('button', { name: /^Slice for/ }));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
    expect(server.objects[0].x).toBe(40);
    expect(server.isNew).toBe(false);
    expect(elsewhere()).toBeNull();
  });

  it('stores what is shown before a model is added to it', async () => {
    vi.mocked(addModel).mockImplementation(async () => arrive());
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    expect(await screen.findByRole('option', { name: 'lid' })).toBeTruthy();
    expect(vi.mocked(saveFile).mock.calls[0][2].objects).toEqual([plateObject]);
    expect(elsewhere()).toBeNull();
  });
});

describe('another printer chosen in a tab that is behind', () => {
  const choose = async () => {
    vi.mocked(fetchStandings).mockResolvedValue([
      { ...slicerContext, id: 4, name: 'Prusa', online: true, extensions: [], slices: true, state: 'none' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('option', { name: /Prusa/ }));
  };

  it('says why the printer stays, and offers to load the file again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onPrinter = vi.fn();
    editor({}, onPrinter);
    await field('Position X (mm)');
    server.objects = [{ ...plateObject, x: 33 }];
    await move(70);
    await pass(800);
    await choose();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('The printer was not changed');
    expect(onPrinter).not.toHaveBeenCalled();
    fireEvent.click(
      [...dialog.querySelectorAll('button')].find((item) => item.textContent === 'Load again') as HTMLElement,
    );
    await waitFor(async () => expect((await field('Position X (mm)')).value).toBe('33'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(elsewhere()).toBeNull();
  });

  it('says so when the last change cannot be sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onPrinter = vi.fn();
    editor({}, onPrinter);
    await field('Position X (mm)');
    offline = true;
    await move(70);
    await choose();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('The printer was not changed');
    expect(onPrinter).not.toHaveBeenCalled();
  });
});
