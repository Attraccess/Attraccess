// @vitest-environment jsdom
// The print dialog on the machine page: choosing, uploading and starting a file.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  deleteFile,
  fetchActiveSession,
  fetchFiles,
  fetchMachineView,
  PrintersApiError,
  startPrint,
  uploadFile,
  type MachineView,
  type PrinterFile,
} from './api';
import { PrinterPanel } from './machine/PrinterPanel';
import { slicerContext } from './slicer.test-utils';
import { fetchLibrary, fetchSlicer } from './slicer/slicerApi';
import { machineView, mount, printerFile as file } from './test-utils';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  deleteFile: vi.fn(),
  fetchActiveSession: vi.fn(),
  fetchFiles: vi.fn(),
  fetchMachineView: vi.fn(),
  startPrint: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  fetchLibrary: vi.fn(),
  fetchSlicer: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-sdk', async (original) => ({
  ...(await original<typeof import('@attraccess/plugins-frontend-sdk')>()),
  usePluginLiveUpdates: vi.fn(),
}));

const idle: MachineView = { ...machineView, state: 'idle' };
const withMaterials = (materials: MachineView['materials']): MachineView => ({
  ...idle,
  capabilities: [...machineView.capabilities, 'materials'],
  materials,
});
const slot = (index: number, more: Partial<MachineView['materials'][number]> = {}) => ({
  slot: index,
  name: `Slot ${index + 1}`,
  type: 'PLA',
  color: null,
  loaded: true,
  ...more,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchMachineView).mockResolvedValue(idle);
  vi.mocked(fetchFiles).mockResolvedValue([file]);
  vi.mocked(fetchSlicer).mockResolvedValue(null);
  vi.mocked(startPrint).mockResolvedValue({ result: 'started' });
  vi.mocked(fetchActiveSession).mockResolvedValue({ usage: { autoEndAt: null } });
});
afterEach(cleanup);

const isDisabled = (name: string) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled;
const input = () => document.querySelector('[data-cy=printers-upload-input]') as HTMLInputElement;

/** A promise the test settles itself. */
function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function openFile() {
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  fireEvent.click(await screen.findByText('cube.gcode'));
  await screen.findByRole('checkbox');
}

async function choose(select: string, option: string) {
  const trigger = document.querySelector(`[data-cy=${select}] button`) as HTMLButtonElement;
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

it('starts a file only after the bed is confirmed and warns about the session end', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({
    ...machineView,
    state: 'idle',
    capabilities: [...machineView.capabilities, 'materials'],
  });
  vi.mocked(fetchActiveSession).mockResolvedValue({
    usage: { autoEndAt: new Date(Date.now() + 30 * 60_000).toISOString() },
  });
  mount(<PrinterPanel resourceId={1} />);
  expect((await screen.findByRole('list', { name: 'Loaded material' })).textContent).toBe('Slot 1: PLA');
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

it('keeps saying why a print was refused, also when the printer reports a fault since', async () => {
  vi.mocked(startPrint).mockImplementation(async () => {
    vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, state: 'error' });
    throw new PrintersApiError('Insert the SD card.', 409);
  });
  const { client } = mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  fireEvent.click(await screen.findByText('cube.gcode'));
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Start print' }));
  const refusal = await screen.findByText('Insert the SD card.');
  // Outside the part that scrolls, where a long list would hide it.
  expect(refusal.closest('[data-slot=modal-body]')).toBeNull();
  await act(() => client.refetchQueries({ queryKey: ['printers', 'machine', 1] }));
  expect(screen.getByText('Insert the SD card.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Start print' })).toBeTruthy();
});

it('says that the printer never confirmed a start, and offers none meanwhile', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, starting: 'unconfirmed' });
  mount(<PrinterPanel resourceId={1} />);
  expect(await screen.findByText(/has not confirmed the start/)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Print a file' }).disabled).toBe(true);
});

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
    await screen.findByText('You can keep files here now. To start one, start a session on the resource.'),
  ).toBeTruthy();
  expect(input().accept).toBe('.gcode');
  fireEvent.change(input(), { target: { files: [new File(['x'], 'a.gcode')] } });
  expect(await screen.findByText('Too large')).toBeTruthy();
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

it('asks for a slot when the file does not say what it needs', async () => {
  vi.mocked(fetchMachineView).mockResolvedValue(withMaterials([slot(0), slot(1)]));
  vi.mocked(fetchFiles).mockResolvedValue([
    { ...file, plates: [{ ...file.plates[0], filaments: [], suggestedMapping: null }] },
  ]);
  mount(<PrinterPanel resourceId={1} />);
  await openFile();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText('Material slot')).toBeTruthy();
  expect(isDisabled('Start print')).toBe(true);
  await choose('printers-mapping-0', 'Slot 2 · PLA');
  await waitFor(() => expect(isDisabled('Start print')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Start print' }));
  await waitFor(() =>
    expect(startPrint).toHaveBeenCalledWith(3, expect.objectContaining({ materialMapping: [1], fileId: 8 })),
  );
});

it('offers every slot when the printer reports none as loaded', async () => {
  const empty = { loaded: false, type: null };
  vi.mocked(fetchMachineView).mockResolvedValue(withMaterials([slot(0, empty), slot(1, empty)]));
  vi.mocked(fetchFiles).mockResolvedValue([{ ...file, plates: [{ ...file.plates[0], suggestedMapping: null }] }]);
  mount(<PrinterPanel resourceId={1} />);
  await openFile();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(isDisabled('Start print')).toBe(true);
  await choose('printers-mapping-0', 'Slot 1');
  await waitFor(() => expect(isDisabled('Start print')).toBe(false));
});

it('cannot be closed during an upload, so its error is not lost', async () => {
  const upload = pending<PrinterFile>();
  vi.mocked(uploadFile).mockReturnValue(upload.promise);
  mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  await screen.findByText('cube.gcode');
  fireEvent.change(input(), { target: { files: [new File(['x'], 'a.gcode')] } });
  expect(await screen.findByText('Uploading …')).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  for (const button of within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' }))
    fireEvent.click(button);
  expect(screen.getByRole('dialog')).toBeTruthy();
  upload.reject(new Error('Too large'));
  expect(await screen.findByText('Too large')).toBeTruthy();
});

it('leaves the URL alone when an upload ends after the person went elsewhere', async () => {
  const upload = pending<PrinterFile>();
  vi.mocked(uploadFile).mockReturnValue(upload.promise);
  function Page() {
    const [shown, setShown] = useState(true);
    return (
      <>
        <button type="button" data-testid="leave" onClick={() => setShown(false)} />
        <output>{useLocation().search}</output>
        {shown && <PrinterPanel resourceId={1} />}
      </>
    );
  }
  mount(<Page />);
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  await screen.findByText('cube.gcode');
  fireEvent.change(input(), { target: { files: [new File(['x'], 'a.gcode')] } });
  await screen.findByText('Uploading …');
  fireEvent.click(screen.getByTestId('leave'));
  const reads = vi.mocked(fetchFiles).mock.calls.length;
  upload.resolve({ ...file, id: 9 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(document.querySelector('output')?.textContent).toBe('?print=1');
  expect(vi.mocked(fetchFiles).mock.calls.length).toBe(reads);
});

it('says why a file was not deleted', async () => {
  vi.mocked(deleteFile).mockRejectedValue(new Error('No permission'));
  mount(<PrinterPanel resourceId={1} />);
  await openFile();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const confirm = await screen.findByRole('alertdialog');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('The file was not deleted: No permission')).toBeTruthy();
});

it('says that the file is being sent and closes when the rest happens by itself', async () => {
  const start = pending<{ result: 'started' | 'sending' }>();
  vi.mocked(startPrint).mockReturnValue(start.promise);
  mount(<PrinterPanel resourceId={1} />);
  await openFile();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Start print' }));
  expect(await screen.findByText('The file is being sent to the printer …')).toBeTruthy();
  vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, starting: 'sending' });
  start.resolve({ result: 'sending' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('The file is being sent to the printer. The print starts by itself.')).toBeTruthy();
  expect(isDisabled('Print a file')).toBe(true);
});

it('keeps the files on screen when reading them again fails', async () => {
  mount(<PrinterPanel resourceId={1} />);
  await openFile();
  vi.mocked(fetchFiles).mockRejectedValue(new Error('Server away'));
  vi.mocked(deleteFile).mockRejectedValue(new Error('No permission'));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('This may be out of date')).toBeTruthy();
  expect(screen.getAllByText('cube.gcode').length).toBeGreaterThan(0);
});

it('chooses an uploaded file without waiting for the list of models beside it', async () => {
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  vi.mocked(fetchLibrary).mockReturnValue(new Promise(() => undefined));
  mount(<PrinterPanel resourceId={1} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Print a file' }));
  await screen.findByText('cube.gcode');
  await waitFor(() => expect(fetchLibrary).toHaveBeenCalled());
  const uploaded = { ...file, id: 9, name: 'new.gcode' };
  vi.mocked(uploadFile).mockResolvedValue(uploaded);
  vi.mocked(fetchFiles).mockResolvedValue([uploaded, file]);
  fireEvent.change(input(), { target: { files: [new File(['x'], 'new.gcode')] } });
  await waitFor(() => expect(screen.getByRole('option', { name: /new\.gcode/ }).ariaSelected).toBe('true'));
  expect(screen.queryByText('Uploading …')).toBeNull();
});
