import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttractapEditor } from './AttractapEditor';

const state = vi.hoisted(() => ({
  reader: undefined as unknown,
  queryOptions: undefined as unknown as { refetchInterval: (query: { state: { data: unknown } }) => number | false },
  mutate: undefined as unknown as ReturnType<typeof vi.fn>,
  updated: undefined as undefined | ((data: unknown, variables: unknown) => void),
  setQueryData: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: state.setQueryData }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetReaderById: (_query: unknown, _key: unknown, options: typeof state.queryOptions) => {
    state.queryOptions = options;
    return { data: state.reader };
  },
  useGetReadersKey: 'readers',
  UseGetReaderByIdKeyFn: () => ['reader'],
  useUpdateReader: (_key: unknown, options: { onSuccess: (data: unknown, variables: unknown) => void }) => {
    state.updated = options.onSuccess;
    return { mutate: state.mutate, isPending: false };
  },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: () => ({ t: (key: string) => key }),
  ResourceSelector: ({
    selection,
    onSelectionChange,
  }: {
    selection: number[];
    onSelectionChange: (ids: number[]) => void;
  }) => <button onClick={() => onSelectionChange([...selection, 9])}>resources {selection.join(',')}</button>,
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock('../../../components/standardDrawer', () => ({
  StandardDrawer: ({ children, isOpen }: { children: React.ReactNode; isOpen: boolean }) =>
    isOpen ? <div>{children}</div> : null,
}));
vi.mock('@heroui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@heroui/react')>()),
  DrawerBody: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DrawerFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DrawerHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DrawerHeading: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));
vi.mock('../pairing/ReaderSecurity', () => ({ ReaderSecurity: () => <div data-testid="reader-security" /> }));

describe('AttractapEditor security tab', () => {
  beforeEach(() => {
    state.reader = undefined;
    state.mutate = vi.fn();
  });

  it('hides the Security tab while there is no reader', () => {
    render(<AttractapEditor isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('tab', { name: 'tabs.general' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'tabs.security' })).toBeNull();
  });

  it('shows the Security tab for an existing reader', () => {
    state.reader = { id: 1, name: 'Door', ledBrightness: 255, resources: [], firmware: { capabilities: {} } };
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('tab', { name: 'tabs.security' })).toBeInTheDocument();
  });
});

describe('AttractapEditor plugin Bluetooth opt-in', () => {
  const reader = (allowPluginBle?: boolean) => ({
    id: 1,
    name: 'Door',
    ledBrightness: 255,
    allowPluginBle,
    resources: [],
    firmware: { capabilities: {} },
  });

  beforeEach(() => {
    state.mutate = vi.fn();
  });

  it('is off by default', () => {
    state.reader = reader(undefined);
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('switch', { name: 'allowPluginBle' })).not.toBeChecked();
    expect(screen.getByText('allowPluginBleDescription')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'allowPluginBle' })).toHaveAccessibleDescription(
      'allowPluginBleDescription',
    );
  });

  it('shows the saved value', () => {
    state.reader = reader(true);
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('switch', { name: 'allowPluginBle' })).toBeChecked();
  });

  it('saves the switch through the reader update', () => {
    state.reader = reader(false);
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'allowPluginBle' }));
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(state.mutate).toHaveBeenCalledWith({
      path: { readerId: 1 },
      body: expect.objectContaining({ name: 'Door', allowPluginBle: true }),
    });
  });

  it('does not send the opt-in on a name-only save', () => {
    state.reader = reader(true);
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('enterReaderName'), { target: { value: 'Front door' } });
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(state.mutate).toHaveBeenCalledTimes(1);
    const [{ body }] = state.mutate.mock.calls[0];
    expect(body).toEqual(expect.objectContaining({ name: 'Front door' }));
    expect(body).not.toHaveProperty('allowPluginBle');
  });
});

describe('AttractapEditor for a BLE Bridge', () => {
  const reader = (capabilities: Record<string, unknown>) => ({
    id: 1,
    name: 'Bridge',
    ledBrightness: 255,
    allowPluginBle: true,
    resources: [],
    firmware: { capabilities: { hasLeds: true, ...capabilities } },
  });

  beforeEach(() => {
    state.mutate = vi.fn();
  });

  it('hides resources, reader display and LED settings, and keeps name, plugin Bluetooth and pairing', () => {
    state.reader = reader({ nfc: false });
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole('tab', { name: 'tabs.resources' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'tabs.readerUi' })).toBeNull();
    expect(screen.queryByText('ledBrightness')).toBeNull();
    expect(screen.getByText('bleBridgeDescription')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('enterReaderName')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'allowPluginBle' })).toBeChecked();
    expect(screen.getByRole('tab', { name: 'tabs.security' })).toBeInTheDocument();
  });

  it('saves only the bridge settings', () => {
    state.reader = reader({ nfc: false });
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    const [{ body }] = state.mutate.mock.calls[0];
    expect(body).toEqual({ name: 'Bridge', connectedResourceIds: [] });
  });

  it.each([
    ['reports NFC', { nfc: true }],
    ['predates the nfc capability', {}],
  ])('shows every setting for a reader that %s', (_name, capabilities) => {
    state.reader = reader(capabilities);
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('tab', { name: 'tabs.resources' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'tabs.readerUi' })).toBeInTheDocument();
    expect(screen.getByText('ledBrightness')).toBeInTheDocument();
    expect(screen.queryByText('bleBridgeDescription')).toBeNull();
  });
});

describe('AttractapEditor right after pairing', () => {
  it('reloads the reader until it reports its firmware, so a bridge gets the bridge settings', () => {
    state.reader = undefined;
    render(<AttractapEditor readerId={1} isOpen onSave={vi.fn()} onCancel={vi.fn()} />);
    const interval = (data: unknown) => state.queryOptions.refetchInterval({ state: { data } });
    expect(interval({ id: 1, firmware: { name: null, capabilities: {} } })).toBe(2000);
    expect(interval({ id: 1, firmware: { name: 'attractap_bridge', capabilities: { nfc: false } } })).toBe(false);
    expect(interval(undefined)).toBe(false);
  });
});

describe('AttractapEditor while the reader is loaded again', () => {
  const reader = (change: object = {}) => ({
    id: 1,
    name: 'Door',
    ledBrightness: 100,
    allowPluginBle: false,
    resources: [{ id: 3 }],
    lastConnection: '2026-12-25T10:00:00Z',
    firmware: { capabilities: { hasLeds: true } },
    ...change,
  });
  const editor = (readerId: number | undefined = 1) => (
    <AttractapEditor readerId={readerId} isOpen={readerId !== undefined} onSave={vi.fn()} onCancel={vi.fn()} />
  );
  const nameInput = () => screen.getByPlaceholderText('enterReaderName');
  const savedBody = () => {
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    return state.mutate.mock.calls.at(-1)?.[0].body;
  };

  beforeEach(() => {
    state.mutate = vi.fn();
    state.reader = reader();
  });

  it('keeps all four edited settings when a heartbeat changed the reader', () => {
    const view = render(editor());
    fireEvent.change(nameInput(), { target: { value: 'Front door' } });
    fireEvent.change(screen.getByRole('slider'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('switch', { name: 'allowPluginBle' }));
    fireEvent.click(screen.getByRole('tab', { name: 'tabs.resources' }));
    fireEvent.click(screen.getByRole('button', { name: 'resources 3' }));

    state.reader = reader({ lastConnection: '2026-12-25T10:00:30Z' });
    view.rerender(editor());

    expect(savedBody()).toEqual({
      name: 'Front door',
      ledBrightness: 40,
      allowPluginBle: true,
      connectedResourceIds: [3, 9],
    });
  });

  it('follows the server in the settings that were not edited', () => {
    const view = render(editor());
    fireEvent.change(nameInput(), { target: { value: 'Front door' } });
    state.reader = reader({ name: 'Gate', ledBrightness: 7, allowPluginBle: true, resources: [{ id: 4 }] });
    view.rerender(editor());
    expect(savedBody()).toEqual({ name: 'Front door', ledBrightness: 7, connectedResourceIds: [4] });
  });

  it('starts from the stored values for another reader and after closing', () => {
    const view = render(editor());
    fireEvent.change(nameInput(), { target: { value: 'Front door' } });
    state.reader = reader({ id: 2, name: 'Workshop' });
    view.rerender(editor(2));
    expect(nameInput()).toHaveValue('Workshop');

    fireEvent.change(nameInput(), { target: { value: 'Typed' } });
    view.rerender(<AttractapEditor readerId={2} isOpen={false} onSave={vi.fn()} onCancel={vi.fn()} />);
    view.rerender(editor(2));
    expect(nameInput()).toHaveValue('Workshop');
  });
});

it('gives a reader reopened right after a save the saved resources, not the ones from before', () => {
  const onSave = vi.fn();
  render(<AttractapEditor readerId={1} isOpen onSave={onSave} onCancel={vi.fn()} />);
  const saved = { id: 1, resources: [{ id: 2 }, { id: 3 }] };
  state.updated?.({ reader: saved }, { path: { readerId: 1 } });
  expect(state.setQueryData).toHaveBeenCalledWith(['reader'], saved);
  expect(onSave).toHaveBeenCalledOnce();
});
