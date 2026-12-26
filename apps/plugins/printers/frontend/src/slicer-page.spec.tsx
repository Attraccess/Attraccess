// @vitest-environment jsdom
// Finding the slicer: the sidebar entry, the printers of a sliced file and the files not ready for a printer.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
afterEach(cleanup);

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
        printerIds: [9],
        candidates: [{ printerId: 1, name: 'Prusa', refusal: null, named: false }],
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
