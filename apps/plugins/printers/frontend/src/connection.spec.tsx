// @vitest-environment jsdom
// Reaching and assigning a printer: key request, certificate, machine and settings when something goes wrong.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  addPrinter,
  deleteFile,
  discoverPrinters,
  fetchFiles,
  fetchPrinter,
  fetchPrinterList,
  fetchResource,
  fetchSetup,
  pollAuthorization,
  PrintersApiError,
  startAuthorization,
  testPrinter,
  updatePrinter,
  updatePrinterSettings,
  uploadFile,
  type AdminPrinter,
} from './api';
import { AddPrinter } from './add/AddPrinter';
import { ConnectionSection } from './device/ConnectionSection';
import { FileList } from './device/FileList';
import { PrinterSettingsSection } from './device/PrinterSettingsSection';
import { MachineSettings } from './settings/MachineSettings';
import { KeyRequest } from './shared/KeyRequest';
import { adminPrinter, mount, printerFile, setups } from './test-utils';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  addPrinter: vi.fn(),
  deleteFile: vi.fn(),
  discoverPrinters: vi.fn(),
  fetchFiles: vi.fn(),
  fetchPrinter: vi.fn(),
  fetchPrinterList: vi.fn(),
  fetchResource: vi.fn(),
  fetchSetup: vi.fn(),
  pollAuthorization: vi.fn(),
  startAuthorization: vi.fn(),
  testPrinter: vi.fn(),
  updatePrinter: vi.fn(),
  updatePrinterSettings: vi.fn(),
  uploadFile: vi.fn(),
}));
// The real selector reads the core's generated API client, which plugin tests do not have.
vi.mock('@attraccess/plugins-frontend-ui', async (original) => ({
  ...(await original<typeof import('@attraccess/plugins-frontend-ui')>()),
  ResourceSelector: ({ onSelectionChange }: { onSelectionChange: (ids: number[]) => void }) => (
    <button type="button" onClick={() => onSelectionChange([77])}>
      pick machine 77
    </button>
  ),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSetup).mockResolvedValue(setups);
  vi.mocked(fetchPrinter).mockResolvedValue(adminPrinter);
  vi.mocked(fetchResource).mockResolvedValue({ id: 1, name: 'Printer one' });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

function Keys() {
  const [host, setHost] = useState('192.0.2.3');
  const [apiKey, setApiKey] = useState('');
  return (
    <>
      <input aria-label="host" value={host} onChange={(event) => setHost(event.target.value)} />
      <input aria-label="key" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
      <KeyRequest driver={setups[0]} host={host} port={null} apiKey={apiKey} onKey={setApiKey} />
    </>
  );
}
const enter = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The first question comes 2 s after the answer to the click is on screen. */
const ask = async (clicks = 1) => {
  for (let click = 0; click < clicks; click += 1) fireEvent.click(button('Ask OctoPrint for a key'));
  await pass(0);
  await pass(2100);
};

it('asks for a key once on a double click and forgets the request with its address', async () => {
  vi.useFakeTimers();
  vi.mocked(startAuthorization).mockResolvedValue({ token: 't', confirmUrl: null });
  vi.mocked(pollAuthorization).mockResolvedValue({ status: 'pending' });
  mount(<Keys />);
  await ask(2);
  expect(startAuthorization).toHaveBeenCalledTimes(1);
  expect(pollAuthorization).toHaveBeenCalledTimes(1);
  enter('host', '192.0.2.4');
  await pass(10_000);
  expect(pollAuthorization).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Confirm the request in OctoPrint.')).toBeNull();
});

it('tells a refused request from one nobody answered', async () => {
  vi.useFakeTimers();
  vi.mocked(startAuthorization).mockResolvedValue({ token: 't', confirmUrl: null });
  vi.mocked(pollAuthorization).mockResolvedValue({ status: 'denied' });
  mount(<Keys />);
  await ask();
  expect(screen.getByRole('alert').textContent).toContain('The request was refused in OctoPrint');
  vi.mocked(pollAuthorization).mockResolvedValue({ status: 'pending' });
  await ask();
  await pass(5 * 60_000);
  expect(screen.getByRole('alert').textContent).toContain('Nobody confirmed the request in time');
});

it('takes back "key received" when the key is edited', async () => {
  vi.useFakeTimers();
  vi.mocked(startAuthorization).mockResolvedValue({ token: 't', confirmUrl: null });
  vi.mocked(pollAuthorization).mockResolvedValue({ status: 'granted', apiKey: 'handed-out' });
  mount(<Keys />);
  await ask();
  expect(screen.getByText('Key received')).toBeTruthy();
  enter('key', 'handed-ou');
  expect(screen.queryByText('Key received')).toBeNull();
});

it('locks the add form while the printer is being asked', async () => {
  vi.mocked(discoverPrinters).mockResolvedValue([
    { driver: 'octoprint', name: 'Found one', host: '192.0.2.9', port: null, serial: null, model: null },
  ]);
  vi.mocked(addPrinter).mockReturnValue(new Promise(() => undefined));
  mount(<AddPrinter onAdded={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(await screen.findByText('Found one'));
  fireEvent.change(screen.getByLabelText(/^API key/), { target: { value: 'secret' } });
  fireEvent.click(button('Add printer'));
  await waitFor(() => expect(button('Back').disabled).toBe(true));
  expect((screen.getByLabelText(/^Address/) as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByLabelText(/^API key/) as HTMLInputElement).disabled).toBe(true);
});

it('shows both certificates and accepts exactly the new one, without unsaved edits', async () => {
  const changed: AdminPrinter = { ...adminPrinter, certificate: 'AA:OLD', certificateChanged: true };
  vi.mocked(fetchPrinter).mockResolvedValue(changed);
  vi.mocked(testPrinter).mockResolvedValue({
    result: 'auth_failed',
    serial: null,
    name: null,
    model: null,
    certificate: 'BB:NEW',
  });
  vi.mocked(updatePrinter).mockResolvedValue(adminPrinter);
  const saved = vi.fn();
  mount(<ConnectionSection deviceId="3" onSaved={saved} />);
  expect(await screen.findByText('AA:OLD')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/^Address/), { target: { value: '192.0.2.99' } });
  expect(screen.queryByRole('button', { name: 'Accept certificate' })).toBeNull();
  fireEvent.click(button('Show the new certificate'));
  expect(await screen.findByText('BB:NEW')).toBeTruthy();
  expect(testPrinter).toHaveBeenCalledWith({ printerId: 3, certificate: null });
  fireEvent.click(button('Accept certificate'));
  expect(updatePrinter).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Accept certificate' }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(updatePrinter).toHaveBeenCalledWith(3, { certificate: 'BB:NEW' });
  expect((screen.getByLabelText(/^Address/) as HTMLInputElement).value).toBe('192.0.2.99');
});

it('assigns any machine and takes the printer off it again', async () => {
  vi.mocked(fetchPrinter).mockResolvedValue({ ...adminPrinter, resourceId: 1 });
  vi.mocked(updatePrinterSettings).mockResolvedValue({ ...adminPrinter, resourceId: 1 });
  mount(<PrinterSettingsSection deviceId="3" />);
  expect(await screen.findByText('Printer one')).toBeTruthy();
  expect(screen.getByRole('link', { name: /How to build the flow/ }).getAttribute('href')).toContain(
    '/en/plugins/printers/overview',
  );
  fireEvent.click(button('Choose resource'));
  fireEvent.click(await screen.findByText('pick machine 77'));
  fireEvent.click(button('Assign'));
  await waitFor(() => expect(updatePrinterSettings).toHaveBeenCalledWith(3, { resourceId: 77 }));
  await waitFor(() => expect(button('No resource').disabled).toBe(false));
  fireEvent.click(button('No resource'));
  await waitFor(() => expect(updatePrinterSettings).toHaveBeenLastCalledWith(3, { resourceId: null }));
});

it('shows a switch as changed while it is being saved, and one change at a time', async () => {
  let finish!: (printer: AdminPrinter) => void;
  vi.mocked(updatePrinterSettings).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  mount(<PrinterSettingsSection deviceId="3" />);
  const camera = (await screen.findByRole('switch', { name: /Members see the camera/ })) as HTMLInputElement;
  fireEvent.click(camera);
  await waitFor(() => expect(camera.checked).toBe(false));
  expect(screen.getByLabelText('Saving')).toBeTruthy();
  fireEvent.click(screen.getByRole('switch', { name: 'Members may upload and start files' }));
  expect(updatePrinterSettings).toHaveBeenCalledTimes(1);
  vi.mocked(fetchPrinter).mockResolvedValue({ ...adminPrinter, membersCamera: false });
  finish({ ...adminPrinter, membersCamera: false });
  await waitFor(() => expect(screen.queryByLabelText('Saving')).toBeNull());
  expect(camera.checked).toBe(false);
});

it('puts the old printer back when the machine cannot get the new one', async () => {
  vi.mocked(fetchPrinterList).mockResolvedValue([
    { id: 3, name: 'Ender', driver: 'octoprint', resourceId: 1 },
    { id: 4, name: 'Voron', driver: 'octoprint', resourceId: null },
  ]);
  vi.mocked(updatePrinterSettings).mockImplementation((id) =>
    id === 4 ? Promise.reject(new Error('Refused.')) : Promise.resolve(adminPrinter),
  );
  mount(<MachineSettings resourceId={1} />);
  await screen.findByText('Printer of this resource');
  fireEvent.click(document.querySelector('[data-cy=printers-resource-printer] button') as HTMLButtonElement);
  fireEvent.click(await screen.findByRole('option', { name: 'Voron' }));
  expect(await screen.findByText('Refused. The resource keeps “Ender”.')).toBeTruthy();
  expect(vi.mocked(updatePrinterSettings).mock.calls).toEqual([
    [3, { resourceId: null }],
    [4, { resourceId: 1 }],
    [3, { resourceId: 1 }],
  ]);
});

it('names the file types of the printer and says why a file was not deleted', async () => {
  vi.mocked(fetchFiles).mockResolvedValue([printerFile]);
  vi.mocked(uploadFile).mockRejectedValue(
    new PrintersApiError('no', 400, 'file_type', undefined, { en: 'This printer cannot print this type of file.' }),
  );
  vi.mocked(deleteFile).mockRejectedValue(new Error('No permission'));
  mount(<FileList deviceId="3" />);
  await screen.findByText('cube.gcode');
  const input = document.querySelector('[data-cy=printers-upload-input]') as HTMLInputElement;
  await waitFor(() => expect(input.accept).toBe('.gcode'));
  fireEvent.change(input, { target: { files: [new File(['x'], 'a.stl')] } });
  expect(await screen.findByText('This printer cannot print this type of file. Allowed: .gcode')).toBeTruthy();
  fireEvent.click(button('Close'));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  fireEvent.click(button('Actions for cube.gcode'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('No permission')).toBeTruthy();
});
