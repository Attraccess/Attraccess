// What the frontend specs share: a query client, a router and examples of what the API answers.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { AdminPrinter, DriverSetup, MachineView, PrinterFile } from './api';

// CI runs these beside everything else: a second is not enough for a dialog to appear.
configure({ asyncUtilTimeout: 15_000 });

const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

export function mount(node: ReactNode, url = '/', client = freshClient()) {
  // A data router with one route for everything, as the app has it.
  const router = createMemoryRouter([{ path: '*', element: node }], { initialEntries: [url] });
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, client, router };
}

/** Deletes a table row through its menu and confirms it. */
export async function deleteRow(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click([...dialog.querySelectorAll('button')].find((item) => item.textContent === 'Delete') as HTMLElement);
}

export const setups: DriverSetup[] = [
  {
    id: 'octoprint',
    name: 'OctoPrint',
    description: { en: 'Any printer run by OctoPrint' },
    steps: [{ en: 'Enter the address of OctoPrint.' }],
    statusOnlyHelp: { en: 'The key may only read.' },
    authorize: true,
    fileExtensions: ['.gcode'],
    setup: [
      { key: 'host', label: { en: 'Address' }, type: 'text', required: true },
      { key: 'port', label: { en: 'Port' }, type: 'number', required: false },
      { key: 'apiKey', label: { en: 'API key' }, type: 'password', required: true, secret: true },
    ],
  },
];

export const adminPrinter: AdminPrinter = {
  id: 3,
  name: 'Ender',
  driver: 'octoprint',
  host: '192.0.2.3',
  port: null,
  serial: null,
  username: null,
  model: 'i3',
  storedSecrets: ['apiKey'],
  certificate: null,
  certificateChanged: false,
  online: true,
  controllable: true,
  capabilities: ['pause', 'cancel'],
  state: 'idle',
  resourceId: null,
  membersControl: true,
  membersUpload: true,
  membersCamera: true,
  noSessionAction: 'none',
  blockOnError: true,
  blockOnOffline: false,
};

export const machineView: MachineView = {
  printerId: 3,
  name: 'Ender',
  online: true,
  state: 'printing',
  starting: null,
  progress: 62,
  remainingSeconds: 2880,
  rights: {
    manager: false,
    hasSession: true,
    control: true,
    cancel: true,
    upload: true,
    start: true,
    mayPrint: true,
    camera: true,
    details: true,
    mayStartSession: true,
  },
  controllable: true,
  capabilities: ['pause', 'cancel', 'start', 'upload', 'files', 'camera', 'light'],
  fileExtensions: ['.gcode'],
  fileName: 'bracket.gcode',
  layer: 101,
  totalLayers: 164,
  temperatures: { nozzle: 220, nozzleTarget: 220, bed: 60, bedTarget: 60, chamber: null },
  light: false,
  materials: [{ slot: 0, name: 'Slot 1', type: 'PLA', color: '#ffffff', loaded: true }],
  filament: { operation: null, changers: [], problem: null },
  homed: null,
  bedAxis: null,
  maxTemperatures: { nozzle: null, bed: null },
  usedGrams: 21,
  nozzleDiameter: null,
  estimated: true,
  faults: [
    {
      severity: 'warning',
      text: { en: 'Filament is running low', de: 'Filament geht zur Neige' },
      url: { en: 'https://example.test/help', de: 'https://example.test/hilfe' },
    },
  ],
};

export const printerFile: PrinterFile = {
  id: 8,
  name: 'cube.gcode',
  sizeBytes: 100,
  printerModel: null,
  createdAt: '2026-01-02T10:00:00.000Z',
  projectId: null,
  outdated: null,
  elsewhere: null,
  plates: [
    {
      plate: 1,
      grams: 34,
      durationSeconds: 7560,
      filaments: [{ index: 0, type: 'PLA', color: null, grams: 34 }],
      hasPreview: true,
      suggestedMapping: [0],
      nozzle: null,
      plateType: null,
    },
  ],
};
