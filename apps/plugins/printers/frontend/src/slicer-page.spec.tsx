// @vitest-environment jsdom
// Finding the slicer: the sidebar entry, the printers of a sliced file and the files not ready for a printer.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrintersApiError } from './api';
import { NotReadyFiles } from './machine/NotReadyFiles';
import { slicerContext } from './slicer.test-utils';
import PrintersPlugin from './plugin';
import { refreshSlicerOffered } from './slicer/sidebarState';
import { SlicedPrintersDialog } from './slicer/SlicedPrintersDialog';
import { fetchLibrary, fetchOverview, fetchSlicer, saveSlicedPrinters } from './slicer/slicerApi';
import { mount } from './test-utils';

vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  fetchLibrary: vi.fn(),
  fetchOverview: vi.fn(),
  fetchSlicer: vi.fn(),
  saveSlicedPrinters: vi.fn(),
}));

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const overview = (offered: boolean) => ({
  userId: 7,
  offered,
  manager: false,
  printers: [],
  configured: true,
  available: true,
});

it('has its sidebar entry only while the slicer is offered to the person', async () => {
  const plugin = new PrintersPlugin();
  const changed = vi.fn();
  plugin.onSidebarItemsChange(changed);
  vi.mocked(fetchOverview).mockResolvedValue(overview(true));
  await refreshSlicerOffered();
  expect(plugin.getSidebarItems().map((item) => [item.label, item.path])).toEqual([['3D printing', '/printer-slicer']]);
  vi.mocked(fetchOverview).mockResolvedValue(overview(false));
  await refreshSlicerOffered();
  expect(plugin.getSidebarItems()).toEqual([]);
  expect(changed).toHaveBeenCalledTimes(2);

  // Signed out: nothing is asked and nothing shown.
  vi.mocked(fetchOverview).mockClear();
  plugin.onApiAuthStateChange({ authToken: '', user: null as never, effectivePermissions: [] });
  expect(fetchOverview).not.toHaveBeenCalled();
});

it('keeps a sliced file for the printers named in it, and refuses those that cannot print it', async () => {
  vi.mocked(saveSlicedPrinters).mockResolvedValue({} as never);
  const saved = vi.fn();
  mount(
    <SlicedPrintersDialog
      file={{
        id: 4,
        name: 'gear.gcode',
        printerModel: 'MK4S',
        printerIds: [],
        isElsewhere: false,
        candidates: [
          { printerId: 1, name: 'Prusa', refusal: null, named: true },
          { printerId: 2, name: 'Bambu', refusal: 'type', named: false },
        ],
      }}
      isNew
      onSaved={saved}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText('Does not take this file type')).toBeTruthy();
  expect(screen.getByRole('option', { name: /Bambu/ }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Keep file' }));
  await waitFor(() => expect(saveSlicedPrinters).toHaveBeenCalledWith(4, [1]));
  await waitFor(() => expect(saved).toHaveBeenCalled());
});

it('saves only a choice among the printers offered, not the links the person cannot see', async () => {
  vi.mocked(saveSlicedPrinters).mockResolvedValue({} as never);
  mount(
    <SlicedPrintersDialog
      file={{
        id: 4,
        name: 'gear.gcode',
        printerModel: null,
        printerIds: [],
        isElsewhere: true,
        candidates: [{ printerId: 1, name: 'Prusa', refusal: null, named: true }],
      }}
      onSaved={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByRole('option', { name: /Prusa/ }));
  fireEvent.click(save);
  await waitFor(() => expect(saveSlicedPrinters).toHaveBeenCalledWith(4, [1]));
});

it('offers to slice the models that are not ready for the printer of a resource', async () => {
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  const entry = {
    kind: 'model' as const,
    userId: 7,
    owner: null,
    lastUsedAt: '2026-01-02T10:00:00.000Z',
    colors: 1,
  };
  vi.mocked(fetchLibrary).mockResolvedValue([
    { ...entry, id: 5, name: 'rocket', printers: [] },
    { ...entry, id: 6, name: 'stand', printers: [{ printerId: 3, name: 'A1', state: 'ready' }] },
  ]);
  const { router } = mount(<NotReadyFiles printerId={3} printerName="A1" resourceId={2} onChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Slice: rocket' }));
  expect(screen.queryByText('stand')).toBeNull();
  await waitFor(() => expect(router.state.location.pathname).toBe('/printer-slicer/5'));
  expect(router.state.location.search).toBe('?printer=3&from=2');
});

it('keeps its sidebar entry while the server does not answer, and asks again', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const plugin = new PrintersPlugin();
  vi.mocked(fetchOverview).mockResolvedValueOnce(overview(true));
  await refreshSlicerOffered();
  vi.mocked(fetchOverview).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(overview(false));
  await refreshSlicerOffered();
  expect(plugin.getSidebarItems()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2_100);
  expect(plugin.getSidebarItems()).toEqual([]);
  vi.mocked(fetchOverview).mockResolvedValueOnce(overview(true));
  await refreshSlicerOffered();
  vi.mocked(fetchOverview).mockRejectedValue(new PrintersApiError('No.', 403));
  await refreshSlicerOffered();
  expect(plugin.getSidebarItems()).toEqual([]);
});

it('tells the dialog when a slice for its printer has ended', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  const rocket = (state: 'running' | 'ready') => [
    {
      kind: 'model' as const,
      id: 5,
      name: 'rocket',
      userId: 7,
      owner: null,
      lastUsedAt: '2026-01-02T10:00:00.000Z',
      colors: 1,
      printers: [{ printerId: 3, name: 'A1', state }],
    },
  ];
  vi.mocked(fetchLibrary).mockResolvedValueOnce(rocket('running')).mockResolvedValue(rocket('ready'));
  const changed = vi.fn();
  mount(<NotReadyFiles printerId={3} printerName="A1" resourceId={2} onChanged={changed} />);
  expect(await screen.findByText('rocket')).toBeTruthy();
  expect(changed).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(3_100));
  await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(screen.queryByText('rocket')).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(fetchLibrary).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenCalledTimes(1);
});
