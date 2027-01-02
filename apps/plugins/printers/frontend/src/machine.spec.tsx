// @vitest-environment jsdom
// The machine page, the list row and the dashboard widget.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchMachineView, fetchOverview, PrintersApiError, sendCommand } from './api';
import { CameraPicture } from './machine/CameraPicture';
import { ListRowStatus } from './machine/ListRowStatus';
import { SessionPrinterCard } from './machine/SessionPrinterCard';
import { PrinterPanel } from './machine/PrinterPanel';
import { slicerContext } from './slicer.test-utils';
import { fetchSlicer } from './slicer/slicerApi';
import { machineView, mount } from './test-utils';
import { PrintersWidget } from './widget/PrintersWidget';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchMachineView: vi.fn(),
  fetchOverview: vi.fn(),
  sendCommand: vi.fn(),
}));
vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  fetchSlicer: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-sdk', async (original) => ({
  ...(await original<typeof import('@attraccess/plugins-frontend-sdk')>()),
  usePluginLiveUpdates: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchMachineView).mockResolvedValue(machineView);
  vi.mocked(fetchSlicer).mockResolvedValue(null);
});
afterEach(cleanup);

it('shows the running print and pauses it', async () => {
  vi.mocked(sendCommand).mockResolvedValue(null);
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('bracket.gcode')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Ender' })).toBeTruthy();
  expect(screen.getByText('62 %')).toBeTruthy();
  expect(screen.getByText(/[Ll]ayer 101 of 164/)).toBeTruthy();
  expect(screen.getByText('220° nozzle, 60° bed')).toBeTruthy();
  expect(screen.getByText('about 21 g so far')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'What does this mean?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  await waitFor(() => expect(sendCommand).toHaveBeenCalledWith(3, 'pause', undefined));
  fireEvent.click(screen.getByRole('button', { name: 'Light' }));
  await waitFor(() => expect(sendCommand).toHaveBeenCalledWith(3, 'light', true));
});

it('leads from the resource to the 3D printing page with its printer chosen, where that can slice', async () => {
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  const { router } = mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Slice a model' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/printer-slicer'));
  expect(router.state.location.search).toBe('?printer=3&from=1');
});

it('says why a command failed', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'paused' });
  vi.mocked(sendCommand).mockRejectedValue(
    new PrintersApiError('no', 409, 'busy', undefined, { en: 'The printer is busy.' }),
  );
  mount(<SessionPrinterCard resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
  expect(await screen.findByText('The printer is busy.')).toBeTruthy();
});

it('shows a person without a session neither the file name nor a button', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    rights: { ...machineView.rights, hasSession: false, control: false, cancel: false, start: false, upload: false },
    fileName: null,
    layer: null,
    temperatures: null,
    usedGrams: null,
    faults: [],
  });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('Start a session on this resource to use the printer.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  expect(screen.queryByText('bracket.gcode')).toBeNull();
});

it('tells a manager without a session that only starting needs one', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    rights: { ...machineView.rights, manager: true, hasSession: false, start: false },
  });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('To start a print, start a session on this resource.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Print a file' })).toBeNull();
});

it('hides a camera that gives no picture and keeps asking', () => {
  mount(<CameraPicture printerId={3} />);
  const image = screen.getByAltText('Camera of the printer');
  fireEvent.error(image);
  expect(screen.getByText('No camera picture')).toBeTruthy();
  fireEvent.load(image);
  expect(screen.queryByText('No camera picture')).toBeNull();
});

it('asks again soon after one missed picture, and seldom a camera that stays silent', () => {
  vi.useFakeTimers();
  mount(<CameraPicture printerId={3} />);
  const image = screen.getByAltText('Camera of the printer') as HTMLImageElement;
  const asked = () => image.src;
  const fails = (waitMs: number) => {
    const before = asked();
    fireEvent.error(image);
    act(() => void vi.advanceTimersByTime(waitMs - 1));
    expect(asked()).toBe(before);
    act(() => void vi.advanceTimersByTime(1));
    expect(asked()).not.toBe(before);
  };
  fails(3_000);
  fails(15_000);
  vi.useRealTimers();
});

const entry = {
  printerId: 3,
  resourceId: 1,
  resourceName: 'Printer one',
  name: 'Ender',
  online: true,
  state: 'printing' as const,
  progress: 62,
  remainingSeconds: 2880,
};

it('puts the progress of a running print into its row of the machine list', async () => {
  vi.mocked(fetchOverview).mockResolvedValue([entry]);
  mount(<ListRowStatus resourceId={1} />);
  expect(await screen.findByText('62 % · 48 min')).toBeTruthy();
});

it('lists running printers first in the widget and counts what does not fit', async () => {
  vi.mocked(fetchOverview).mockResolvedValue([
    { ...entry, printerId: 1, resourceName: 'Off', online: false, state: null },
    { ...entry, printerId: 2, resourceName: 'Ready', state: 'idle', progress: null },
    entry,
  ]);
  mount(<PrintersWidget size="small" />);
  expect(await screen.findByText('Printer one')).toBeTruthy();
  expect(screen.getByText('and 1 more')).toBeTruthy();
  expect(screen.queryByText('Off')).toBeNull();
});

it('says so when no printer belongs to a machine the person sees', async () => {
  vi.mocked(fetchOverview).mockResolvedValue([]);
  mount(<PrintersWidget />);
  expect(await screen.findByText('No printer is assigned to a resource you can see.')).toBeTruthy();
});

it('shows nothing live of a printer that does not answer', async () => {
  // The API keeps only the fault that says why it is not connected to.
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    online: false,
    faults: [
      { severity: 'serious', text: { en: 'The certificate has changed', de: 'Das Zertifikat hat sich geändert' } },
    ],
  });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('The printer does not answer, so its current state is not known.')).toBeTruthy();
  expect(screen.getByText('Not reachable')).toBeTruthy();
  expect(screen.queryByText('bracket.gcode')).toBeNull();
  expect(screen.queryByText(/62 %|nozzle|so far|Loaded/)).toBeNull();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByText('The certificate has changed')).toBeTruthy();
});

it('leaves the session card out on the page of the machine, which shows the full card', async () => {
  mount(<SessionPrinterCard resourceId={1} />, '/resources/1');
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetchMachineView).not.toHaveBeenCalled();
  cleanup();
  mount(<SessionPrinterCard resourceId={1} />);
  expect(await screen.findByText('bracket.gcode')).toBeTruthy();
  expect(screen.queryByRole('tab')).toBeNull();
});

it('leads from the session card to the screens of the machine page', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    capabilities: [...machineView.capabilities, 'move'],
    materials: [],
  });
  const { router } = mount(<SessionPrinterCard resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'More controls' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/resources/1'));
  expect(router.state.location.search).toBe('?printerScreen=move');
});

it('gives the date with a time that is not today', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, remainingSeconds: 48 * 3600 });
  mount(<PrinterPanel resourceId={1} />);
  const day = new Date(Date.now() + 48 * 3600_000).toLocaleDateString('en', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  expect(await screen.findByText(new RegExp(`done at about ${day}, `))).toBeTruthy();
});

const member = { ...machineView.rights, control: false, cancel: false, start: false, upload: false };

it('offers the own files whenever nothing can be started, whatever the printer does', async () => {
  for (const view of [
    machineView,
    { ...machineView, online: false, capabilities: [] },
    { ...machineView, state: 'error' as const },
  ]) {
    vi.mocked(fetchMachineView).mockResolvedValue(view);
    mount(<PrinterPanel resourceId={1} />);
    expect(await screen.findByRole('button', { name: 'My files' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Print a file' })).toBeNull();
    cleanup();
  }
});

it('says why a person with a session has no controls', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle', rights: member });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText(/You can only watch this printer/)).toBeTruthy();
  cleanup();
  // During the print of somebody else, whatever the person may do otherwise.
  for (const rights of [member, { ...member, start: true, upload: true }]) {
    vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, rights });
    mount(<PrinterPanel resourceId={1} />);
    expect(await screen.findByText('You cannot pause or cancel this print.')).toBeTruthy();
    cleanup();
  }
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, controllable: false, rights: member });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('This printer only reports its status.')).toBeTruthy();
  expect(screen.queryByText(/only watch/)).toBeNull();
});

it('does not advise a session that would allow nothing more', async () => {
  const rights = { ...member, hasSession: false };
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, rights: { ...rights, sessionHelps: false } });
  mount(<PrinterPanel resourceId={1} />);
  await screen.findByText('Printing');
  expect(screen.queryByText(/Start a session/)).toBeNull();
  cleanup();
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, controllable: false, rights });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('This printer only reports its status.')).toBeTruthy();
  expect(screen.queryByText(/Start a session/)).toBeNull();
});

it('keeps the card when reading it again fails', async () => {
  vi.mocked(sendCommand).mockImplementation(() => {
    vi.mocked(fetchMachineView).mockRejectedValue(new Error('Server away'));
    return Promise.resolve(null);
  });
  mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
  expect(await screen.findByText('This may be out of date')).toBeTruthy();
  expect(screen.getByText('Server away')).toBeTruthy();
  expect(screen.getByText('bracket.gcode')).toBeTruthy();
});

it('says in words that a print is paused', async () => {
  vi.mocked(fetchOverview).mockResolvedValue([{ ...entry, state: 'paused' }]);
  mount(<ListRowStatus resourceId={1} />);
  expect(await screen.findByText('Paused · 62 %')).toBeTruthy();
});
