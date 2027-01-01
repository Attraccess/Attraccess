// @vitest-environment jsdom
// The pieces on the host's device pages, machine settings and system settings.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddPrinter } from './add/AddPrinter';
import {
  addPrinter,
  discoverPrinters,
  fetchFiles,
  fetchPluginSettings,
  fetchPrinter,
  fetchPrinterList,
  fetchPrints,
  fetchPrintUsers,
  fetchResource,
  fetchSetup,
  pollAuthorization,
  PrintersApiError,
  savePluginSettings,
  startAuthorization,
  testPrinter,
  updatePrinter,
  updatePrinterSettings,
} from './api';
import { ConnectionSection } from './device/ConnectionSection';
import { FileList } from './device/FileList';
import { PrinterSettingsSection } from './device/PrinterSettingsSection';
import { PrintHistory } from './device/PrintHistory';
import PrintersPlugin from './plugin';
import { MachineSettings } from './settings/MachineSettings';
import { PrinterPluginSettings } from './settings/PrinterPluginSettings';
import { adminPrinter, mount, setups } from './test-utils';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  addPrinter: vi.fn(),
  discoverPrinters: vi.fn(),
  fetchFiles: vi.fn(),
  fetchPluginSettings: vi.fn(),
  fetchPrinter: vi.fn(),
  fetchPrinterList: vi.fn(),
  fetchPrints: vi.fn(),
  fetchPrintUsers: vi.fn(),
  fetchResource: vi.fn(),
  fetchSetup: vi.fn(),
  pollAuthorization: vi.fn(),
  savePluginSettings: vi.fn(),
  startAuthorization: vi.fn(),
  testPrinter: vi.fn(),
  updatePrinter: vi.fn(),
  updatePrinterSettings: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSetup).mockResolvedValue(setups);
  vi.mocked(fetchPrinter).mockResolvedValue(adminPrinter);
  vi.mocked(fetchResource).mockResolvedValue({ id: 1, name: 'Printer one' });
});
afterEach(cleanup);

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('offers one kind of device and plugs into pages, list, dashboard and settings', () => {
  const plugin = new PrintersPlugin();
  const ui = plugin.getDeviceUi();
  expect(ui.kinds.map((kind) => kind.name)).toEqual(['3D printer']);
  expect(ui.sections?.map((section) => section.key)).toEqual(['connection', 'printer']);
  expect(ui.tabs?.map((tab) => tab.key)).toEqual(['files', 'prints']);
  expect(plugin.getDashboardWidgets().map((widget) => widget.id)).toEqual(['printers-overview']);
  expect(plugin.getSlotContributions()).toHaveLength(5);
  expect(plugin.getRoutes().map((route) => route.path)).toEqual(['/printer-slicer', '/printer-slicer/:fileId']);
});

it('leads to the brands when nothing is found, tests and adds', async () => {
  vi.mocked(discoverPrinters).mockResolvedValue([]);
  vi.mocked(testPrinter).mockResolvedValue({ result: 'status_only', serial: null, name: null, model: 'i3' });
  vi.mocked(addPrinter)
    .mockRejectedValueOnce(new PrintersApiError('twice', 409, 'duplicate'))
    .mockRejectedValueOnce(new PrintersApiError('refused', 400, 'connection', 'auth_failed'))
    .mockResolvedValueOnce(adminPrinter);
  const added = vi.fn();
  mount(<AddPrinter onAdded={added} onCancel={vi.fn()} />);
  expect(await screen.findByText('No new printer found')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'My printer is not listed' }));
  expect(await screen.findByText('Any printer run by OctoPrint')).toBeTruthy();
  fireEvent.click(screen.getByText('OctoPrint'));
  expect(screen.getByText('Enter the address of OctoPrint.')).toBeTruthy();
  type(/^Address/, ' 192.0.2.3 ');
  type(/^API key/, 'secret');
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
  expect(await screen.findByText('Connected, but control is not possible')).toBeTruthy();
  expect(screen.getByText('The key may only read. (i3)')).toBeTruthy();
  expect(testPrinter).toHaveBeenCalledWith({ driver: 'octoprint', host: '192.0.2.3', port: null, apiKey: 'secret' });
  const add = screen.getByRole('button', { name: 'Add printer' });
  fireEvent.click(add);
  expect(await screen.findByText('This printer has been added already.')).toBeTruthy();
  fireEvent.click(add);
  expect(await screen.findByText('Credentials refused')).toBeTruthy();
  fireEvent.click(add);
  await waitFor(() => expect(added).toHaveBeenCalledWith('3'));
});

it('fills the form from a found printer and takes the key OctoPrint hands out', async () => {
  vi.mocked(discoverPrinters).mockResolvedValue([
    { driver: 'octoprint', name: 'Found one', host: '192.0.2.9', port: 5000, serial: null, model: null },
  ]);
  vi.mocked(startAuthorization).mockResolvedValue({ token: 't', confirmUrl: 'http://192.0.2.9/confirm' });
  vi.mocked(pollAuthorization).mockResolvedValue({ status: 'granted', apiKey: 'handed-out' });
  mount(<AddPrinter onAdded={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(await screen.findByText('Found one'));
  expect((screen.getByLabelText(/^Address/) as HTMLInputElement).value).toBe('192.0.2.9');
  fireEvent.click(screen.getByRole('button', { name: 'Ask OctoPrint for a key' }));
  expect(await screen.findByRole('link', { name: 'Open OctoPrint' })).toBeTruthy();
  expect(await screen.findByText('Key received', undefined, { timeout: 4000 })).toBeTruthy();
  expect((screen.getByLabelText(/^API key/) as HTMLInputElement).value).toBe('handed-out');
});

it('saves the connection and keeps a stored key that is left empty', async () => {
  vi.mocked(updatePrinter).mockResolvedValue({ ...adminPrinter, host: '192.0.2.4' });
  const saved = vi.fn();
  mount(<ConnectionSection deviceId="3" onSaved={saved} />);
  await screen.findByText('Stored. Leave empty to keep it.');
  type(/^Address/, '192.0.2.4');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(updatePrinter).toHaveBeenCalledWith(3, { driver: 'octoprint', host: '192.0.2.4', port: null });
});

it('stores each printer setting as it is switched', async () => {
  vi.mocked(updatePrinterSettings)
    .mockResolvedValueOnce({ ...adminPrinter, membersCamera: false })
    .mockRejectedValueOnce(new Error('No permission'));
  mount(<PrinterSettingsSection deviceId="3" />);
  fireEvent.click(await screen.findByRole('switch', { name: 'Members see the camera' }));
  await waitFor(() => expect(updatePrinterSettings).toHaveBeenCalledWith(3, { membersCamera: false }));
  fireEvent.click(screen.getByRole('switch', { name: 'Members may upload and start files' }));
  expect(await screen.findByText('No permission')).toBeTruthy();
});

it('warns at the offline block not to use it when a session switches the power', async () => {
  mount(<PrinterSettingsSection deviceId="3" />);
  const block = await screen.findByRole('switch', {
    name: 'Also block the resource while the printer is not reachable',
  });
  const help = document.getElementById(block.getAttribute('aria-describedby') ?? '');
  expect(help?.textContent).toContain('switches the printer');
});

it('shows the printer of a machine with its settings', async () => {
  vi.mocked(fetchPrinterList).mockResolvedValue([{ id: 3, name: 'Ender', driver: 'octoprint', resourceId: 1 }]);
  mount(<MachineSettings resourceId={1} />);
  expect(await screen.findByRole('switch', { name: 'Members see the camera' })).toBeTruthy();
  expect(screen.getByText('Printer of this resource')).toBeTruthy();
});

it('stores retention and upload limit, an empty retention for ever', async () => {
  vi.mocked(fetchPluginSettings).mockResolvedValue({ retentionDays: 365, maxUploadMb: 200 });
  vi.mocked(savePluginSettings).mockResolvedValue({ retentionDays: null, maxUploadMb: 200 });
  mount(<PrinterPluginSettings />);
  await screen.findByLabelText(/Keep print history/);
  type(/Keep print history/, '');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Saved')).toBeTruthy();
  expect(savePluginSettings).toHaveBeenCalledWith({ retentionDays: null, maxUploadMb: 200 });
});

it('lists the files and the prints of a printer', async () => {
  vi.mocked(fetchFiles).mockResolvedValue([
    {
      id: 8,
      name: 'cube.gcode',
      sizeBytes: 1,
      printerModel: null,
      projectId: null,
      outdated: null,
      elsewhere: null,
      createdAt: '2026-01-02T10:00:00.000Z',
      plates: [
        {
          plate: 1,
          grams: 34,
          durationSeconds: 3900,
          filaments: [],
          hasPreview: false,
          suggestedMapping: null,
          nozzle: null,
          plateType: null,
        },
      ],
    },
  ]);
  const print = {
    id: 1,
    fileName: 'bracket.gcode',
    userName: null,
    hasUser: false,
    hasSession: false,
    result: 'cancelled' as const,
    progress: 40,
    startedAt: '2026-01-02T10:00:00.000Z',
    endedAt: '2026-01-02T11:00:00.000Z',
    durationSeconds: 3600,
    grams: 13.6,
    measured: false,
  };
  vi.mocked(fetchPrintUsers).mockResolvedValue([{ id: 2, name: 'Mo' }]);
  vi.mocked(fetchPrints).mockResolvedValue({
    total: 3,
    items: [
      print,
      { ...print, id: 2, result: null, state: 'paused', grams: null, userName: 'Mo', hasUser: true },
      { ...print, id: 3, hasUser: true, measured: true, durationSeconds: 0 },
    ],
  });
  mount(<FileList deviceId="3" />);
  expect(await screen.findByText('1 h 05 min')).toBeTruthy();
  expect(screen.getByText('34 g')).toBeTruthy();
  cleanup();
  mount(<PrintHistory deviceId="3" />);
  expect(await screen.findByText('Without a session')).toBeTruthy();
  expect(await screen.findByText('about 14 g')).toBeTruthy();
  expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0);
  expect(screen.getByText('Not visible to you')).toBeTruthy();
  expect(screen.getByText('Paused')).toBeTruthy();
  expect(screen.queryByText('Printing')).toBeNull();
  expect(screen.getByText('0 min')).toBeTruthy();
});

it('titles a failed search as such and explains a request without an answer', async () => {
  vi.mocked(discoverPrinters).mockRejectedValue(new TypeError('Failed to fetch'));
  mount(<AddPrinter onAdded={vi.fn()} onCancel={vi.fn()} />);
  expect(await screen.findByText('The search did not work')).toBeTruthy();
  expect(screen.getByText(/Attraccess cannot be reached/)).toBeTruthy();
  expect(screen.queryByText('No new printer found')).toBeNull();
});

it('tells a manager whose file it is', async () => {
  const file = {
    id: 8,
    name: 'bracket.gcode',
    sizeBytes: 1,
    uploader: { id: 2, username: 'ben' },
    printerModel: null,
    projectId: null,
    outdated: null,
    elsewhere: null,
    createdAt: '2026-01-02T10:00:00.000Z',
    plates: [],
  };
  vi.mocked(fetchFiles).mockResolvedValue([file, { ...file, id: 9, uploader: { id: 3, username: 'clara' } }]);
  mount(<FileList deviceId="3" />);
  expect(await screen.findByText('clara')).toBeTruthy();
  expect(screen.getByText('ben')).toBeTruthy();
  expect(screen.getByRole('columnheader', { name: /Uploaded by/ })).toBeTruthy();
});
