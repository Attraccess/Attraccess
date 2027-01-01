// @vitest-environment jsdom
// The slicing settings of a printer and the system settings of the slicer: what is kept, sent and refused.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SlicingSetup } from '../../../../shared/slicer/types';
import { PrintersApiError } from '../../api';
import { deleteRow, mount } from '../../test-utils';
import {
  deleteProfile,
  fetchImportedProfiles,
  fetchMachineOptions,
  fetchMachineProfiles,
  fetchSlicerSettings,
  fetchSlicerStatus,
  fetchSlicing,
  importProfile,
  saveSlicerSettings,
  saveSlicing,
  type MachineOptions,
  type MachineProfile,
  type SlicerSettingsView,
  type SlicingView,
} from '../slicerApi';
import { draftOf, proposed, setupOf } from './setupDraft';
import { SlicerAdminSettings } from './SlicerAdminSettings';
import { SlicingSettings } from './SlicingSettings';

vi.mock('../slicerApi', async (original) => ({
  ...(await original<typeof import('../slicerApi')>()),
  deleteProfile: vi.fn(),
  fetchImportedProfiles: vi.fn(),
  fetchMachineOptions: vi.fn(),
  fetchMachineProfiles: vi.fn(),
  fetchSlicerSettings: vi.fn(),
  fetchSlicerStatus: vi.fn(),
  fetchSlicing: vi.fn(),
  importProfile: vi.fn(),
  saveSlicerSettings: vi.fn(),
  saveSlicing: vi.fn(),
}));

const machine: MachineProfile = {
  vendor: 'BBL',
  name: 'Bambu Lab A1 mini 0.4 nozzle',
  model: 'Bambu Lab A1 mini',
  nozzle: 0.4,
  defaultProcess: 'Standard',
  defaultFilaments: ['PLA'],
};
const builtin = (name: string) => ({ source: 'builtin' as const, vendor: 'BBL', name });
const nozzleOf = (name: string): SlicingSetup['nozzles'][number] => ({
  machine: builtin(name),
  processes: { fine: builtin('Fine'), standard: builtin('Standard'), fast: builtin('Draft') },
});
const wide: MachineProfile = { ...machine, name: 'Bambu Lab A1 mini 0.6 nozzle', nozzle: 0.6 };
const stored: SlicingSetup = {
  nozzles: [nozzleOf(machine.name)],
  nozzle: machine.name,
  plates: ['Textured PEI Plate'],
  plate: 'Textured PEI Plate',
  filaments: ['PLA'],
};
const process = (name: string, layerHeight: number) => ({ key: name, name, ref: builtin(name), layerHeight });
const options: MachineOptions = {
  diameter: 0.4,
  standardProcess: 'Standard',
  usualFilaments: ['PLA'],
  processes: [process('Extra fine', 0.08), process('Fine', 0.12), process('Standard', 0.2), process('Draft', 0.28)],
  filaments: ['ABS', 'PETG', 'PLA'].map((name) => ({ key: name, name, type: name })),
};
const view = (setup: SlicingSetup | null): SlicingView => ({ membersMaySlice: true, membersAdvanced: true, setup });
const settings: SlicerSettingsView = {
  url: 'https://slicer:8582',
  tokenConfigured: true,
  source: 'settings',
  deploymentProblem: null,
  concurrency: 1,
  timeoutMinutes: 10,
  maxModelMb: 100,
  retentionDays: 90,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSlicerStatus).mockResolvedValue({ state: 'connected', orcaslicer: '2.5.4' });
  vi.mocked(fetchImportedProfiles).mockResolvedValue([]);
  vi.mocked(fetchMachineProfiles).mockResolvedValue([machine, wide]);
  vi.mocked(fetchMachineOptions).mockResolvedValue(options);
  vi.mocked(fetchSlicing).mockResolvedValue(view(stored));
  vi.mocked(fetchSlicerSettings).mockResolvedValue(settings);
});
afterEach(cleanup);

const cards = () => screen.getAllByRole('option').map((card) => card.textContent);
const card = (name: string) => screen.getByRole('option', { name });
const saveButton = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
// By label: the token is a password field, which has no role.
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } });

it('keeps a setup as it is, with an own printer profile among the nozzles', () => {
  const own = { ...nozzleOf(''), machine: { source: 'imported' as const, id: 4 } };
  const setup: SlicingSetup = { ...stored, nozzles: [...stored.nozzles, own], nozzle: 'imported:4' };
  const draft = draftOf(setup, [machine, wide], null);
  expect(draft).toMatchObject({ vendor: 'BBL', model: 'Bambu Lab A1 mini', nozzle: 'imported:4' });
  expect(setupOf(draft)).toEqual(setup);
});

it('proposes the qualities of every nozzle from its own profiles, and offers every filament', () => {
  const other = { ...options, diameter: 0.6, standardProcess: 'Wide', processes: [process('Wide', 0.3)] };
  const draft = { ...draftOf(null, [], machine), machines: [builtin(machine.name), builtin(wide.name)] };
  const known = new Map([[machine.name, options]]);
  // Until all are read nothing can be stored.
  expect(setupOf(proposed(draft, known))).toBeNull();
  expect(setupOf(proposed(draft, known.set(wide.name, other)))).toEqual({
    ...stored,
    nozzles: [
      stored.nozzles[0],
      {
        machine: builtin(wide.name),
        processes: { fine: builtin('Wide'), standard: builtin('Wide'), fast: builtin('Wide') },
      },
    ],
    filaments: null,
  });
  expect(setupOf(draftOf(null, [], null))).toBeNull();
});

it('says that a printer with two nozzles cannot be sliced for, instead of a form that cannot be saved', async () => {
  vi.mocked(fetchSlicing).mockResolvedValue({ ...view(null), hasTwoNozzles: true });
  mount(<SlicingSettings printerId={3} />);
  expect(await screen.findByText(/Printers with two nozzles cannot be sliced for yet/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

it('offers several nozzles and plates, with a usual one of each', async () => {
  vi.mocked(fetchSlicing).mockResolvedValue({ ...view(null), suggestion: machine });
  vi.mocked(saveSlicing).mockResolvedValue(view(stored));
  mount(<SlicingSettings printerId={3} />);
  fireEvent.click(await screen.findByRole('option', { name: /0\.6 mm/ }));
  fireEvent.click(card('Cool Plate'));
  await waitFor(() => expect(saveButton().disabled).toBe(false));
  fireEvent.click(saveButton());
  await waitFor(() => expect(saveSlicing).toHaveBeenCalled());
  expect(vi.mocked(saveSlicing).mock.calls[0][1].setup).toMatchObject({
    nozzles: [{ machine: builtin(machine.name) }, { machine: builtin(wide.name) }],
    nozzle: machine.name,
    plates: expect.arrayContaining(['Textured PEI Plate', 'Cool Plate']),
    plate: 'Textured PEI Plate',
    filaments: null,
  });
});

it('leaves a deselected filament deselected and stores nothing until one is chosen', async () => {
  mount(<SlicingSettings printerId={3} />);
  fireEvent.click(await screen.findByRole('option', { name: 'PLA' }));
  expect(await screen.findByText(/Something is missing/)).toBeTruthy();
  expect(card('PLA').getAttribute('aria-selected')).toBe('false');
  expect(saveButton().disabled).toBe(true);
});

it('lists chosen filaments first and keeps those a search hides', async () => {
  vi.mocked(saveSlicing).mockResolvedValue(view(stored));
  mount(<SlicingSettings printerId={3} />);
  await screen.findByRole('option', { name: 'ABS' });
  expect(cards().filter((name) => options.filaments.some((item) => item.name === name))).toEqual([
    'PLA',
    'ABS',
    'PETG',
  ]);

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search filaments' }), { target: { value: 'petg' } });
  expect(screen.queryByRole('option', { name: 'ABS' })).toBeNull();
  fireEvent.click(card('PETG'));
  fireEvent.click(saveButton());
  await waitFor(() => expect(saveSlicing).toHaveBeenCalled());
  expect(vi.mocked(saveSlicing).mock.calls[0][1].setup?.filaments).toEqual(['PLA', 'PETG']);

  // "Saved" goes away with the next change.
  expect(await screen.findByText('Saved')).toBeTruthy();
  fireEvent.click(card('PETG'));
  expect(screen.queryByText('Saved')).toBeNull();
});

it('saves a member switch at once, without the profiles', async () => {
  vi.mocked(saveSlicing).mockResolvedValue({ ...view(stored), membersMaySlice: false });
  mount(<SlicingSettings printerId={3} />);
  const control = (await screen.findByRole('switch', { name: 'Members may slice' })) as HTMLInputElement;
  fireEvent.click(control);
  await waitFor(() => expect(saveSlicing).toHaveBeenCalledWith(3, { membersMaySlice: false }));
  await waitFor(() => expect(control.checked).toBe(false));
});

it('says at once that a chosen imported profile is gone', async () => {
  vi.mocked(fetchSlicing).mockResolvedValue(view({ ...stored, filaments: ['imported:6'] }));
  mount(<SlicingSettings printerId={3} />);
  expect(await screen.findByRole('option', { name: /not available any more/i })).toBeTruthy();
  expect(screen.getByText(/A chosen profile is not available/)).toBeTruthy();
  expect(saveButton().disabled).toBe(true);
});

it('imports every file it can and names the others', async () => {
  vi.mocked(importProfile).mockImplementation(async (content) => {
    if (content === 'broken') throw new Error('Not a profile.');
    return { id: 1, kind: 'filament', name: content };
  });
  mount(<SlicerAdminSettings />);
  await screen.findByRole('button', { name: 'Import profile' });
  const files = [
    new File(['broken'], 'a.json'),
    new File(['x'.repeat(256 * 1024 + 1)], 'huge.json'),
    new File(['good'], 'b.json'),
  ];
  fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files } });
  expect(await screen.findByText('a.json: Not a profile.')).toBeTruthy();
  expect(screen.getByText(/^huge\.json: The file is too large/)).toBeTruthy();
  expect(importProfile).toHaveBeenCalledTimes(2);
});

it('names the range and sends no limit outside of it', async () => {
  mount(<SlicerAdminSettings />);
  await screen.findByRole('textbox', { name: 'Slices at the same time' });
  expect(await screen.findByText('Connected, OrcaSlicer 2.5.4')).toBeTruthy();
  expect(document.querySelector('[data-cy="printers-slicer-state"]')).toBeTruthy();
  for (const value of ['', '0', '-1', '1.5', '1e', '5']) {
    type('Slices at the same time', value);
    expect(screen.getByText('Enter a whole number from 1 to 4.')).toBeTruthy();
  }
  type('Slices at the same time', '2');
  type('Delete unused models after (days)', '1e');
  expect(screen.getByText(/from 1 to 3650, or leave it empty/)).toBeTruthy();
  fireEvent.click(saveButton());
  expect(saveSlicerSettings).not.toHaveBeenCalled();

  vi.mocked(saveSlicerSettings).mockResolvedValue({ ...settings, concurrency: 2, retentionDays: null });
  type('Delete unused models after (days)', '');
  fireEvent.click(saveButton());
  await waitFor(() =>
    expect(saveSlicerSettings).toHaveBeenCalledWith({
      concurrency: 2,
      timeoutMinutes: 10,
      maxModelMb: 100,
      retentionDays: null,
    }),
  );
});

it('sends the address and the token only when the connection changes', async () => {
  vi.mocked(saveSlicerSettings).mockResolvedValue({ ...settings, url: 'https://other:8582' });
  mount(<SlicerAdminSettings />);
  await screen.findByRole('textbox', { name: 'Address of the slicer' });
  const sent = () => vi.mocked(saveSlicerSettings).mock.lastCall?.[0];

  type('Address of the slicer', '');
  expect(screen.getByText(/To disconnect the slicer/)).toBeTruthy();
  fireEvent.click(saveButton());
  expect(saveSlicerSettings).not.toHaveBeenCalled();

  // Without the token: the server asks for it again.
  type('Address of the slicer', 'https://other:8582/');
  fireEvent.click(saveButton());
  await waitFor(() => expect(sent()).toMatchObject({ url: 'https://other:8582/' }));
  expect(sent()).not.toHaveProperty('token');
  await screen.findByText('Saved');

  type('Token', 'secret');
  expect(screen.queryByText('Saved')).toBeNull();
  fireEvent.click(saveButton());
  await waitFor(() => expect(sent()).toMatchObject({ token: 'secret' }));
  await waitFor(() =>
    expect((screen.getByLabelText('Token', { selector: 'input' }) as HTMLInputElement).value).toBe(''),
  );
});

it('removes the connection after asking and empties the address', async () => {
  vi.mocked(saveSlicerSettings).mockResolvedValue({ ...settings, url: null, tokenConfigured: false });
  mount(<SlicerAdminSettings />);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove connection' }));
  expect(saveSlicerSettings).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  const confirm = [...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Remove connection');
  fireEvent.click(confirm as HTMLButtonElement);
  await waitFor(() => expect(saveSlicerSettings).toHaveBeenCalledWith({ url: null }));
  await waitFor(() =>
    expect((screen.getByRole('textbox', { name: 'Address of the slicer' }) as HTMLInputElement).value).toBe(''),
  );
});

it('says that a profile was not deleted, and why', async () => {
  vi.mocked(fetchImportedProfiles).mockResolvedValue([{ id: 4, kind: 'filament', name: 'Own PLA' }]);
  vi.mocked(deleteProfile).mockRejectedValue(new PrintersApiError('A printer still uses it.', 409, 'in_use'));
  mount(<SlicerAdminSettings />);
  await deleteRow('Own PLA');
  expect(await screen.findByText('The profile was not deleted')).toBeTruthy();
  expect(screen.getByText('A printer still uses it.')).toBeTruthy();
  expect(deleteProfile).toHaveBeenCalledWith(4);
});

it('says when the profiles cannot be read and reads them again', async () => {
  vi.mocked(fetchImportedProfiles).mockRejectedValueOnce(new PrintersApiError('Not now.', 503));
  mount(<SlicerAdminSettings />);
  expect(await screen.findByText('Not now.')).toBeTruthy();
  expect(screen.queryByText(/No profiles/)).toBeNull();
  vi.mocked(fetchImportedProfiles).mockResolvedValue([{ id: 4, kind: 'filament', name: 'Own PLA' }]);
  fireEvent.click(screen.getByRole('button', { name: /again|retry/i }));
  expect(await screen.findByText('Own PLA')).toBeTruthy();
});

it('names a deployment connection that cannot be used', async () => {
  vi.mocked(fetchSlicerSettings).mockResolvedValue({
    ...settings,
    url: null,
    source: 'deployment',
    deploymentProblem: 'PRINTERS_SLICER_TOKEN is missing.',
  });
  mount(<SlicerAdminSettings />);
  expect(await screen.findByText('The connection given by the deployment cannot be used')).toBeTruthy();
  expect(screen.getByText('PRINTERS_SLICER_TOKEN is missing.')).toBeTruthy();
  expect(screen.queryByText(/^Address of the slicer/)).toBeNull();
});

it('does not call a connection connected whose check just failed', async () => {
  mount(<SlicerAdminSettings />);
  await screen.findByText('Connected, OrcaSlicer 2.5.4');
  vi.mocked(fetchSlicerStatus).mockRejectedValue(new PrintersApiError('Server is busy.', 503));
  fireEvent.click(screen.getByRole('button', { name: 'Check connection' }));
  expect(await screen.findByText('The connection could not be checked')).toBeTruthy();
  expect(screen.getByText('Server is busy.')).toBeTruthy();
  expect(screen.queryByText(/^Connected/)).toBeNull();
});

it('keeps the slicing settings in sight when the slicer cannot be checked', async () => {
  vi.mocked(fetchSlicerStatus).mockRejectedValueOnce(new PrintersApiError('Server is busy.', 503));
  mount(<SlicingSettings printerId={3} />);
  expect(await screen.findByText('Server is busy.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('option', { name: 'PLA' })).toBeTruthy();
  expect(screen.queryByText('Server is busy.')).toBeNull();
});

it('shows no slicing settings where no slicer is set up', async () => {
  vi.mocked(fetchSlicerStatus).mockResolvedValue({ state: 'not_configured', orcaslicer: null });
  const { container } = mount(<SlicingSettings printerId={3} />);
  await waitFor(() => expect(container.querySelector('[data-cy=printers-slicing]')).toBeNull());
  expect(fetchSlicing).not.toHaveBeenCalled();
});
