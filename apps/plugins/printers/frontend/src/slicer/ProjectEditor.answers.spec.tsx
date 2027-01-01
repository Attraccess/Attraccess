// @vitest-environment jsdom
// A request whose answer gets lost may have reached the server all the same: the editor must neither take its own change
// for another tab's, nor replace what another tab stored.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_UNANSWERED_WRITES } from '../../../shared/slicer/limits';
import { commonContent, isCurrent, printerContent, revisionOf, uploadStamp } from '../../../shared/slicer/revision';
import type { MeshInfo, PlateObject, ProjectView, SliceChoices, WriteIds } from '../../../shared/slicer/types';
import { fetchMachineView, PrintersApiError } from '../api';
import {
  doneJob,
  meshBytes,
  nozzleProfiles,
  pickTool,
  plateObject,
  slicerContext,
  slicerNozzle,
  slicerProject,
  toolField,
  stubLayout,
} from '../slicer.test-utils';
import { machineView, mount } from '../test-utils';
import { ProjectEditor } from './ProjectEditor';
import {
  addModel,
  cancelJob,
  fetchFileOn,
  fetchJob,
  fetchMesh,
  fetchProfiles,
  fetchStandings,
  saveFile,
  sliceFile,
  type FileChange,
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
  fetchProfiles: vi.fn(),
  fetchFileOn: vi.fn(),
  fetchStandings: vi.fn(),
  saveFile: vi.fn(),
  sliceFile: vi.fn(),
}));

/** What the server holds of the file on the printer, with the rules it takes changes by. */
let server: { meshes: MeshInfo[]; objects: PlateObject[]; choices: SliceChoices; isNew: boolean; writes: WriteIds };
/** The next answers that get lost after the server has done what was asked. */
let lose = 0;
let offline = false;
let others = 0;

const revision = () => revisionOf(server.objects, server.choices, server.isNew, server.writes);
const view = (): ProjectView => ({ ...slicerProject, ...server, revision: revision() });
const noAnswer = () => new TypeError('Failed to fetch');
const answer = <T,>(value: T): T => {
  if (lose > 0) {
    lose -= 1;
    throw noAnswer();
  }
  return value;
};
/** Stores as the server does: a write is remembered on the part it changes, and on the parts it says differ. */
const store = (next: Pick<FileChange, 'objects' | 'choices' | 'differs'>, writeId: string) => {
  const { objects = server.objects, choices = server.choices } = next;
  const same = (content: typeof commonContent) => content(objects, choices) === content(server.objects, server.choices);
  const writes = {
    common: same(commonContent) && !next.differs?.includes('common') ? server.writes.common : writeId,
    printer:
      !server.isNew && same(printerContent) && !next.differs?.includes('printer') ? server.writes.printer : writeId,
  };
  server = { ...server, objects, choices, isNew: false, writes };
};
/** What another tab or device stores. */
const elsewhereStores = (next: Parameters<typeof store>[0]) => store(next, `other${++others}`);
const moveElsewhere = (x: number) => elsewhereStores({ objects: [{ ...server.objects[0], x }] });
const lid = (): { mesh: MeshInfo; object: PlateObject } => ({
  mesh: { ...slicerProject.meshes[0], id: 'm2', name: 'lid' },
  object: { ...plateObject, id: 'o3', meshId: 'm2', name: 'lid', x: 150 },
});
/** The model arrives at the server, which keeps it with the plate as it is. `sent`: the upload, when not another's. */
const arrive = (sent?: { write: string; seen: string | null }) => {
  const { write, seen } = sent ?? { write: `other${++others}`, seen: server.writes.common };
  const { mesh, object } = lid();
  server = {
    meshes: [...server.meshes, mesh],
    objects: [...server.objects, object],
    choices: server.choices,
    isNew: false,
    writes: {
      common: uploadStamp(write, server.writes.common, seen),
      printer: server.isNew ? write : server.writes.printer,
    },
  };
  return view();
};
/** As the server takes an upload, answering with `then`. */
const uploaded =
  (then: () => ProjectView | never | Promise<ProjectView> = view): typeof addModel =>
  async (_file, _printer, _model, sent) => {
    arrive(sent);
    return then();
  };
const lost = () => {
  throw noAnswer();
};

beforeEach(() => {
  vi.resetAllMocks();
  server = {
    meshes: slicerProject.meshes,
    objects: [plateObject],
    choices: slicerProject.choices,
    isNew: false,
    writes: slicerProject.writes,
  };
  lose = 0;
  offline = false;
  stubLayout();
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(fetchProfiles).mockResolvedValue(nozzleProfiles);
  vi.mocked(fetchStandings).mockResolvedValue([]);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(fetchFileOn).mockImplementation(async () => {
    if (offline) throw noAnswer();
    return view();
  });
  vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => {
    if (offline) throw noAnswer();
    // The server's own limit.
    if ((patch.unanswered ?? []).length > MAX_UNANSWERED_WRITES) throw new PrintersApiError('Too many.', 400);
    const stored = { revision: revision(), writes: server.writes, isNew: server.isNew };
    if (!isCurrent(stored, patch.revision ?? '', patch.unanswered))
      throw new PrintersApiError('', 409, 'project_changed');
    store(patch, patch.writeId as string);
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
      backTo="/printer-slicer"
      onPrinter={onPrinter}
    />,
  );
const field = toolField;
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
    // The same file each time, as when it is chosen from the disk again.
    target: { files: [new File(['x'], name, { lastModified: 1 })] },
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
    moveElsewhere(33);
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
    vi.mocked(addModel).mockImplementation(
      uploaded(() => {
        throw new PrintersApiError('Request failed (HTTP 504).', 504);
      }),
    );
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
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
    arrive(vi.mocked(addModel).mock.calls[0][3]);
    await move(70);
    await pass(800);
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
    expect(elsewhere()).toBeNull();
    expect(positions()).toEqual([
      ['bracket', 70],
      ['lid', 150],
    ]);
  });

  it('is taken over when it arrives after a later change was saved', async () => {
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    vi.mocked(fetchJob).mockImplementation(async () => ({ ...doneJob, outdated: true, revision: revision() }));
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
    await move(70);
    await pass(800);
    arrive(vi.mocked(addModel).mock.calls[0][3]);
    await move(80);
    await pass(800);
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
    expect(elsewhere()).toBeNull();
    expect(positions()).toEqual([
      ['bracket', 80],
      ['lid', 150],
    ]);
  });

  it('takes nothing over when another tab changed the file before it arrived', async () => {
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
    strengthElsewhere('strong');
    arrive(vi.mocked(addModel).mock.calls[0][3]);
    await move(70);
    await pass(800);
    expect(elsewhere()).toBeTruthy();
    expect(server.choices.strength).toBe('strong');
  });

  it('takes over no model that another tab added', async () => {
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
    fireEvent.click(await screen.findByRole('button', { name: 'Slice' }));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that there was no answer when nothing is queued', async () => {
    vi.mocked(sliceFile).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    fireEvent.click(await screen.findByRole('button', { name: 'Slice' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/server|connection|reach/i);
  });

  it('says that a cancel got no answer only while the slice still waits or runs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(fetchJob).mockImplementation(async () => ({ ...queued, revision: revision() }));
    vi.mocked(cancelJob).mockRejectedValue(noAnswer());
    editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/server|connection|reach/i);
    vi.mocked(fetchJob).mockImplementation(async () => ({ ...doneJob, id: 4, revision: revision() }));
    await pass(3_000);
    expect(screen.queryByRole('alert')).toBeNull();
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

it('keeps the model of a deleted part on the server while the deletion can be undone', async () => {
  vi.mocked(addModel).mockImplementation(uploaded());
  editor();
  await pickTool('Delete');
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  upload('lid.stl');
  await waitFor(() => expect(positions()).toEqual([['lid', 150]]));
  expect(vi.mocked(addModel).mock.lastCall?.[3].keep).toEqual(['m1']);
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
    fireEvent.click(await screen.findByRole('button', { name: 'Slice' }));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
    expect(server.objects[0].x).toBe(40);
    expect(server.isNew).toBe(false);
    expect(elsewhere()).toBeNull();
  });

  it('stores what is shown before a model is added to it', async () => {
    vi.mocked(addModel).mockImplementation(uploaded());
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
    expect(vi.mocked(saveFile).mock.calls[0][2].objects).toEqual([plateObject]);
    expect(elsewhere()).toBeNull();
  });
});

describe('an edit whose save fails while another request waits behind it', () => {
  it('is saved by the one that waits', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    // The model got no answer and the file cannot be read either, so every request looks for the model first.
    offline = true;
    upload('lid.stl');
    await dismiss();
    let fail: () => void = () => undefined;
    vi.mocked(fetchFileOn).mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(noAnswer()))));
    await move(70);
    await pass(800);
    // Asked to close the tab, the person stays; this looks for the model once more.
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    offline = false;
    await act(async () => fail());
    await pass(100);
    expect(positions()).toEqual([['bracket', 70]]);
    expect(notSaved()).toBeNull();
  });
});

describe('a file that cannot be read when a model is looked for', () => {
  it('says that the last change is not saved when both requests are refused', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    offline = true;
    upload('lid.stl');
    await dismiss();
    const signedOut = new PrintersApiError('Signed out.', 401);
    let fail: () => void = () => undefined;
    vi.mocked(fetchFileOn)
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(signedOut))))
      .mockRejectedValue(signedOut);
    await move(70);
    await pass(800);
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await act(async () => fail());
    await pass(100);
    expect(notSaved()).toBeTruthy();
  });

  it('is read again later, so that the file can be sliced', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    vi.mocked(sliceFile).mockResolvedValue({ ...doneJob, state: 'waiting', stats: null, revision: revision() });
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
    offline = true;
    upload('lid.stl');
    await dismiss();
    offline = false;
    fireEvent.click(await screen.findByRole('button', { name: 'Slice' }));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
  });
});

describe('another printer chosen in a tab that is behind', () => {
  const choose = async () => {
    vi.mocked(fetchStandings).mockResolvedValue([
      {
        ...slicerContext,
        volume: slicerNozzle.volume,
        id: 4,
        name: 'Prusa',
        online: true,
        extensions: [],
        slices: true,
        state: 'none',
      },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('option', { name: /Prusa/ }));
  };

  it('says why the printer stays, and offers to load the file again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onPrinter = vi.fn();
    editor({}, onPrinter);
    await field('Position X (mm)');
    moveElsewhere(33);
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

const strength = async (name: 'Strong' | 'Normal') => {
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }));
};
const strengthElsewhere = (value: SliceChoices['strength']) =>
  elsewhereStores({ choices: { ...server.choices, strength: value } });

describe('a change elsewhere that leaves the file as it was before', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('is not replaced by the retry of a save that did arrive', async () => {
    editor();
    await field('Position X (mm)');
    lose = 1;
    await strength('Strong');
    await pass(800);
    expect(server.choices.strength).toBe('strong');
    offline = true;
    await pass(4_000);
    strengthElsewhere('normal');
    offline = false;
    await pass(60_000);
    expect(server.choices.strength).toBe('normal');
    expect(elsewhere()).toBeTruthy();
  });

  it('is not replaced by changes that were made and undone without a connection', async () => {
    editor();
    await field('Position X (mm)');
    offline = true;
    await strength('Strong');
    await pass(800);
    await strength('Normal');
    await pass(800);
    strengthElsewhere('strong');
    offline = false;
    await pass(60_000);
    expect(server.choices.strength).toBe('strong');
    expect(elsewhere()).toBeTruthy();
  });
});

describe('a save the server only gets to after a later one', () => {
  /** The next save is answered with a 504 while the server has not got to it; returns how to let it arrive. */
  const delayNext = () => {
    const take = vi.mocked(saveFile).getMockImplementation() as typeof saveFile;
    let arriveNow = async (): Promise<unknown> => undefined;
    vi.mocked(saveFile).mockImplementationOnce(async (...args) => {
      arriveNow = () => take(...args);
      throw new PrintersApiError('Request failed (HTTP 504).', 504);
    });
    return () => arriveNow();
  };
  const start = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    editor();
    await field('Position X (mm)');
  };
  const goOn = async () => {
    await move(90);
    await pass(800);
    expect(elsewhere()).toBeNull();
    expect(server.objects[0].x).toBe(90);
  };

  it.each([
    ['a choice for all printers', () => strength('Strong'), () => strength('Normal')],
    ['a place on this printer', () => move(70), () => move(40)],
  ])('does not undo the undoing of %s', async (_what, change, undo) => {
    await start();
    const late = delayNext();
    await change();
    await pass(800);
    await undo();
    await pass(800);
    await expect(late()).rejects.toMatchObject({ code: 'project_changed' });
    expect([server.choices.strength, server.objects[0].x]).toEqual(['normal', 40]);
    await goOn();
  });

  it('does not come back when what was chosen before it is chosen once more', async () => {
    await start();
    delayNext();
    await strength('Strong');
    await pass(800);
    const late = delayNext();
    await strength('Normal');
    await pass(800);
    await strength('Strong');
    await pass(800);
    await expect(late()).rejects.toMatchObject({ code: 'project_changed' });
    expect(server.choices.strength).toBe('strong');
    await goOn();
  });
});

describe('loading the file again', () => {
  const changedElsewhere = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    editor();
    await field('Position X (mm)');
    moveElsewhere(33);
    await move(70);
    await pass(800);
    expect(elsewhere()).toBeTruthy();
  };
  const loadAgain = () => fireEvent.click(screen.getByRole('button', { name: 'Load again' }));
  const shown = async () => (await field('Position X (mm)')).value;

  it.each([
    ['not sent yet', 0],
    ['due to be saved', 800],
  ])('wins over a change made while it is on its way and %s', async (_what, waited) => {
    await changedElsewhere();
    let arrive = () => undefined as void;
    vi.mocked(fetchFileOn).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return view();
    });
    loadAgain();
    await move(80);
    await pass(waited);
    await act(async () => arrive());
    await pass(800);
    expect(await shown()).toBe('33');
    expect(server.objects[0].x).toBe(33);
    expect(elsewhere()).toBeNull();
    expect(notSaved()).toBeNull();
    // And it saves again from there.
    await move(90);
    await pass(800);
    expect(server.objects[0].x).toBe(90);
    expect(elsewhere()).toBeNull();
  });

  it('leaves nothing to undo that would replace the change made elsewhere', async () => {
    await changedElsewhere();
    loadAgain();
    await waitFor(async () => expect(await shown()).toBe('33'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' }).disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await pass(800);
    expect(server.objects[0].x).toBe(33);
  });

  it('keeps the change when the file cannot be read', async () => {
    await changedElsewhere();
    vi.mocked(fetchFileOn).mockRejectedValueOnce(noAnswer());
    loadAgain();
    await pass(800);
    expect(await shown()).toBe('70');
    expect(elsewhere()).toBeTruthy();
  });

  /** Saves that all fail with `failure`, then the server answers again. */
  const failSaves = async (failure: () => Error) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    editor();
    await field('Position X (mm)');
    const save = vi.mocked(saveFile).getMockImplementation() as typeof saveFile;
    vi.mocked(saveFile).mockImplementation(async () => {
      throw failure();
    });
    for (let x = 50; x < 54; x++) {
      await move(x);
      await pass(800);
    }
    vi.mocked(saveFile).mockImplementation(save);
  };
  /** The next save gets no answer, and is tried again after the first wait. */
  const retriedShortly = async () => {
    vi.mocked(saveFile).mockRejectedValueOnce(noAnswer());
    await move(70);
    await pass(800);
    await pass(3_000);
    expect(server.objects[0].x).toBe(70);
  };

  it('starts the waits for an answer from the front', async () => {
    await failSaves(noAnswer);
    moveElsewhere(33);
    await move(60);
    await pass(800);
    loadAgain();
    await pass(800);
    await retriedShortly();
  });

  it('waits shortly after refused saves, which were answered', async () => {
    await failSaves(() => new PrintersApiError('No.', 400, 'invalid_option'));
    await retriedShortly();
  });
});

describe('a model that never arrived, and one added elsewhere', () => {
  it('takes the other one in only with a notice', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(addModel).mockRejectedValue(noAnswer());
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
    await move(70);
    await pass(800);
    arrive();
    await move(80);
    await pass(800);
    expect(elsewhere()).toBeTruthy();
    expect(screen.queryByRole('option', { name: /lid$/ })).toBeNull();
    expect(positions()).toEqual([
      ['bracket', 70],
      ['lid', 150],
    ]);
  });
});

describe('a model that arrived, with neither the answer nor the file to be read', () => {
  const lostUpload = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(addModel).mockImplementationOnce(uploaded(lost));
    vi.mocked(fetchFileOn).mockRejectedValueOnce(noAnswer());
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await dismiss();
  };

  it('is not sent twice when it is chosen again', async () => {
    vi.mocked(addModel).mockImplementation(uploaded());
    await lostUpload();
    upload('lid.stl');
    await pass(800);
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
    expect(elsewhere()).toBeNull();
    expect(screen.getAllByRole('option', { name: /lid$/ })).toHaveLength(1);
    expect(positions()).toEqual([
      ['bracket', 40],
      ['lid', 150],
    ]);
  });

  it('is not sent twice when it is chosen again after it has shown up', async () => {
    vi.mocked(addModel).mockImplementation(uploaded());
    await lostUpload();
    await pass(5_000);
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
    upload('lid.stl');
    await pass(800);
    expect(addModel).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('option', { name: /lid$/ })).toHaveLength(1);
    // Chosen once more, it is a second one on purpose.
    upload('lid.stl');
    await pass(800);
    expect(addModel).toHaveBeenCalledTimes(2);
  });

  it('is part of the slice that is asked for next', async () => {
    vi.mocked(sliceFile).mockImplementation(async (_file, _printer, from) => {
      if (from !== revision()) throw new PrintersApiError('', 409, 'project_changed');
      return { ...doneJob, state: 'waiting', stats: null, revision: from };
    });
    await lostUpload();
    fireEvent.click(await screen.findByRole('button', { name: 'Slice' }));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
    expect(screen.getByRole('option', { name: /lid$/ })).toBeTruthy();
    expect(elsewhere()).toBeNull();
  });
});

describe('requests still on their way', () => {
  /** A job of what the server has, asked again when the window is looked at. */
  const lookAgain = async () => {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await pass(100);
  };
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(fetchJob).mockImplementation(async () => ({ ...doneJob, outdated: true, revision: revision() }));
  });
  afterEach(() => focusManager.setFocused(undefined));

  it('are not taken for a change elsewhere while the upload waits for its answer', async () => {
    let answerNow = () => undefined as void;
    vi.mocked(addModel).mockImplementation(
      uploaded(async () => {
        const added = view();
        await new Promise<void>((resolve) => (answerNow = resolve));
        return added;
      }),
    );
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await pass(100);
    await lookAgain();
    expect(elsewhere()).toBeNull();
    await act(async () => answerNow());
    await pass(800);
    expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
    expect(elsewhere()).toBeNull();
  });

  it('make the tab ask before it is reloaded', async () => {
    vi.mocked(addModel).mockImplementation(() => new Promise(() => undefined));
    editor();
    await field('Position X (mm)');
    upload('lid.stl');
    await pass(100);
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
  });

  it('are named by what is sent while the page goes', async () => {
    vi.mocked(saveFile).mockImplementationOnce(async (_file, _printer, patch) => {
      store(patch, patch.writeId as string);
      return new Promise(() => undefined);
    });
    editor();
    await field('Position X (mm)');
    await move(70);
    await pass(800);
    await move(80);
    window.dispatchEvent(new Event('pagehide'));
    await pass(100);
    expect(positions()).toEqual([['bracket', 80]]);
  });
});
