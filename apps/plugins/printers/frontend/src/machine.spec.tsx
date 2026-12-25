// @vitest-environment jsdom
// The machine page, the print dialog, the list row and the dashboard widget.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  fetchActiveSession,
  fetchFiles,
  fetchMachineView,
  fetchOverview,
  fetchResource,
  PrintersApiError,
  sendCommand,
  startPrint,
  uploadFile,
  type PrinterFile,
} from './api';
import { CameraPicture } from './machine/CameraPicture';
import { ListRowStatus } from './machine/ListRowStatus';
import { SessionPrinterCard } from './machine/SessionPrinterCard';
import { PrinterPanel } from './machine/PrinterPanel';
import { machineView, mount } from './test-utils';
import { PrintersWidget } from './widget/PrintersWidget';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchActiveSession: vi.fn(),
  fetchFiles: vi.fn(),
  fetchMachineView: vi.fn(),
  fetchOverview: vi.fn(),
  fetchResource: vi.fn(),
  sendCommand: vi.fn(),
  startPrint: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-sdk', async (original) => ({
  ...(await original<typeof import('@attraccess/plugins-frontend-sdk')>()),
  usePluginLiveUpdates: vi.fn(),
}));

const file: PrinterFile = {
  id: 8,
  name: 'cube.gcode',
  sizeBytes: 100,
  userId: 2,
  printerModel: null,
  createdAt: '2026-01-02T10:00:00.000Z',
  plates: [
    {
      plate: 1,
      grams: 34,
      durationSeconds: 7560,
      filaments: [{ index: 0, type: 'PLA', color: null, grams: 34 }],
      hasPreview: true,
      suggestedMapping: [0],
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchMachineView).mockResolvedValue(machineView);
  vi.mocked(fetchFiles).mockResolvedValue([file]);
  vi.mocked(fetchResource).mockResolvedValue({ id: 1, name: 'Printer', maxSessionDurationMinutes: 30 });
  vi.mocked(fetchActiveSession).mockResolvedValue({ usage: { userId: 2, startTime: new Date().toISOString() } });
});
afterEach(cleanup);

it('shows the running print and pauses it', async () => {
  vi.mocked(sendCommand).mockResolvedValue(null);
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('bracket.gcode')).toBeTruthy();
  expect(screen.getByRole('heading', { name: '3D printer' })).toBeTruthy();
  expect(screen.getByText(/62 % · layer 101 of 164/)).toBeTruthy();
  expect(screen.getByText(/Nozzle 220 °C · Bed 60 °C · about 21 g so far/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'What does this mean?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  await waitFor(() => expect(sendCommand).toHaveBeenCalledWith(3, 'pause', undefined));
  fireEvent.click(screen.getByRole('button', { name: 'Light on' }));
  await waitFor(() => expect(sendCommand).toHaveBeenCalledWith(3, 'light', true));
});

it('says why a command failed', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'paused' });
  vi.mocked(sendCommand).mockRejectedValue(
    new PrintersApiError('no', 409, 'busy', undefined, { en: 'The printer is busy.' }),
  );
  mount(<PrinterPanel resourceId={1} compact />);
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
  expect(await screen.findByText('Start a session on this machine to use the printer.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  expect(screen.queryByText('bracket.gcode')).toBeNull();
});

it('starts a file only after the bed is confirmed and warns about the session end', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    capabilities: [...machineView.capabilities, 'materials'],
  });
  vi.mocked(startPrint).mockResolvedValue(null);
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('Loaded: PLA')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Print a file' }));
  fireEvent.click(await screen.findByText('cube.gcode'));
  expect(await screen.findByText('About 2 h 06 min · 34 g · PLA')).toBeTruthy();
  expect(await screen.findByText('The print outlasts your session')).toBeTruthy();
  const start = screen.getByRole('button', { name: 'Start print' });
  expect((start as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(start);
  await waitFor(() =>
    expect(startPrint).toHaveBeenCalledWith(3, { fileId: 8, plate: 1, bedConfirmed: true, materialMapping: [0] }),
  );
}, 30_000);

it('keeps the files of a person without a session and reports a refused upload', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    rights: { ...machineView.rights, hasSession: false, start: false, control: false, cancel: false },
  });
  vi.mocked(uploadFile).mockRejectedValue(new Error('Too large'));
  mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'My files' }));
  expect(
    await screen.findByText('You can keep files here now. To start one, start a session on the machine.'),
  ).toBeTruthy();
  const input = document.querySelector('[data-cy=printers-upload-input]') as HTMLInputElement;
  expect(input.accept).toBe('.gcode');
  fireEvent.change(input, { target: { files: [new File(['x'], 'a.gcode')] } });
  expect(await screen.findByText('Too large')).toBeTruthy();
});

it('tells a manager without a session that only starting needs one', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    rights: { ...machineView.rights, manager: true, hasSession: false, start: false },
  });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('To start a print, start a session on this machine.')).toBeTruthy();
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
  expect(await screen.findByText('No printer is assigned to a machine you can see.')).toBeTruthy();
});

it('shows nothing live of a printer that does not answer', async () => {
  // The API keeps only the fault that says why it is not connected to.
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    online: false,
    faults: [{ severity: 'serious', text: 'The certificate has changed' }],
  });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText('The printer does not answer, so its current state is not known.')).toBeTruthy();
  expect(screen.getByText('Not reachable')).toBeTruthy();
  expect(screen.queryByText('bracket.gcode')).toBeNull();
  expect(screen.queryByText(/62 %|Nozzle|so far|Loaded:/)).toBeNull();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByText('The certificate has changed')).toBeTruthy();
});

it('does not tell a person who may not use the machine to start a session', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    rights: { ...machineView.rights, hasSession: false, start: false, control: false, mayStartSession: false },
  });
  mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'My files' }));
  expect(await screen.findByText('cube.gcode')).toBeTruthy();
  expect(screen.queryByText(/start a session/i)).toBeNull();
});

it('leaves the session card out on the page of the machine, which shows the full card', async () => {
  mount(<SessionPrinterCard resourceId={1} />, '/resources/1');
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetchMachineView).not.toHaveBeenCalled();
  cleanup();
  mount(<SessionPrinterCard resourceId={1} />);
  expect(await screen.findByText('bracket.gcode')).toBeTruthy();
});

it('keeps the print dialog and its file when the page builds the card anew', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  // As the machine page does between the phone and the desktop layout.
  function Layouts() {
    const [wide, setWide] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setWide(true)}>
          rotate
        </button>
        {wide ? (
          <div>
            <PrinterPanel resourceId={1} />
          </div>
        ) : (
          <PrinterPanel resourceId={1} />
        )}
      </>
    );
  }
  mount(<Layouts />);
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  fireEvent.click(await screen.findByText('cube.gcode'));
  expect(await screen.findByText('About 2 h 06 min · 34 g · PLA')).toBeTruthy();
  fireEvent.click(screen.getByText('rotate'));
  expect(await screen.findByText('About 2 h 06 min · 34 g · PLA')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('shows the colours of the file and of the loaded slots, and whose file it is', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    capabilities: [...machineView.capabilities, 'materials'],
  });
  vi.mocked(fetchFiles).mockResolvedValue([
    {
      ...file,
      uploader: { id: 2, username: 'ben' },
      plates: [{ ...file.plates[0], filaments: [{ index: 0, type: 'PLA', color: '#ff0000', grams: 34 }] }],
    },
  ]);
  mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  expect(await screen.findByText(/· ben$/)).toBeTruthy();
  fireEvent.click(screen.getByText('cube.gcode'));
  await screen.findByText('About 2 h 06 min · 34 g · PLA');
  // The file's filament and the chosen slot.
  expect(document.querySelectorAll('[data-slot=color-swatch]').length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText(/#ffffff/)).toBeNull();
});

it('gives the date with a time that is not today', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, remainingSeconds: 48 * 3600 });
  mount(<PrinterPanel resourceId={1} />);
  const day = new Date(Date.now() + 48 * 3600_000).toLocaleDateString('en', { day: 'numeric', month: 'numeric' });
  expect(await screen.findByText(new RegExp(`done at about ${day}, `))).toBeTruthy();
});
