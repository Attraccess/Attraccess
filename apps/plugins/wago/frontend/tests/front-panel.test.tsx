// Tests live controls and apply behavior with isolated controller endpoints.
// FEATURE: WAGO front panel edits never replace applied control routing.
import { FLOW_NODE_PREVIEW_QUERY_KEY } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeMeasurement } from '../../measurement-contract';
import { BUILTIN_MODBUS_PROFILES, duplicateProfile } from '../../modbus/model';
import { CHANNEL_ENABLED_CAPABILITY } from '../../shared/capabilities';
import { FrontPanel } from '../src/front-panel/FrontPanel';
import { addDevice, busConnection, deviceReadingChannels, saveDevice } from '../src/front-panel/model';
import { useFrontPanel } from '../src/front-panel/working-copy/useFrontPanel';
import { DIGITAL_TERMINALS } from '../../backend/configuration/digital';
import { updateTerminal } from '../src/front-panel/model';

const api = vi.hoisted(() => ({
  getDraft: vi.fn(),
  baseline: vi.fn(),
  save: vi.fn(),
  validate: vi.fn(),
  review: vi.fn(),
  publish: vi.fn(),
  manual: vi.fn(),
  diagnostics: vi.fn(),
}));
vi.mock('../src/api/client', async (original) => ({
  ...(await original<typeof import('../src/api/client')>()),
  getDraft: api.getDraft,
  getConfigurationBaseline: api.baseline,
  saveDraft: api.save,
  validateConfiguration: api.validate,
  reviewConfiguration: api.review,
  publishConfiguration: api.publish,
  manualCommand: api.manual,
}));
vi.mock('../src/diagnostics/diagnostics', () => ({ useWagoDiagnostics: () => api.diagnostics() }));

const snapshot = {
  version: 1,
  physicalPoints: [{ id: 'relay', hardwareProfile: '751-9301', channel: 0 }],
  logicalChannels: [
    {
      id: 'output',
      physicalPointId: 'relay',
      profile: 'generic-digital-output',
      capabilities: ['output'],
      disconnectPolicy: { mode: 'hold' },
    },
  ],
};
const draft = {
  controllerId: 1,
  snapshot: JSON.stringify(snapshot),
  presetProvenance: JSON.stringify({ editor: { names: { output: 'Laser power' }, presets: [] } }),
  updatedAt: '2026-09-30T10:00:00.000Z',
  reviewedHash: null,
};
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  </MemoryRouter>
);

it('shows all meter sections and keeps available phases current when one register faults', async () => {
  const added = addDevice(
    { snapshot: { version: 1, physicalPoints: [], logicalChannels: [] }, metadata: { names: {}, presets: [] } },
    'Three-phase meter',
    { disabledChannels: true },
  ).configuration;
  // Every reading enabled, as in a configuration published before readings could be disabled.
  const meter = required(added.snapshot.modbus?.devices[0]);
  const configuration = saveDevice(added, meter, busConnection(added.snapshot), BUILTIN_MODBUS_PROFILES[0], {
    disabledChannels: true,
    disabledReadings: new Set(),
  });
  const meterDraft = {
    ...draft,
    snapshot: JSON.stringify(configuration.snapshot),
    presetProvenance: JSON.stringify({ editor: configuration.metadata }),
  };
  api.getDraft.mockResolvedValue(meterDraft);
  api.baseline.mockResolvedValue({ ...meterDraft, revision: 7, state: 'applied' });
  const data = api.diagnostics().data;
  api.diagnostics.mockReturnValue({
    ...api.diagnostics(),
    data: {
      ...data,
      channels: configuration.snapshot.logicalChannels.map((channel) => {
        const point = configuration.snapshot.physicalPoints.find((point) => point.id === channel.physicalPointId);
        const measurement = BUILTIN_MODBUS_PROFILES[0].measurements.find((m) => m.id === point?.modbus?.measurementId);
        if (!measurement) throw new Error('Missing measurement fixture');
        const fault = measurement.id === 'ct-ratio' ? { code: 'modbus_exception' } : null;
        const value = measurement.id === 'meter-code' ? 0x1112 : measurement.id === 'frequency' ? 50.123 : 0;
        return {
          id: channel.id,
          current: !fault,
          fault,
          samples: [
            {
              ...encodeMeasurement(channel.id, value, {
                unit: measurement.unit,
                scale: 1,
                offset: 0,
                kind: measurement.kind,
              }),
              kind: 'measurement',
              current: !fault,
            },
          ],
        };
      }),
    },
  });
  render(<FrontPanel controllerId={1} />, { wrapper });
  await screen.findByText('L2 voltage');
  expect(screen.getByText('L3 voltage')).toBeTruthy();
  expect(screen.getByText('50.123 Hz')).toBeTruthy();
  expect(screen.getByLabelText('Online')).toBeTruthy();
  expect(screen.queryByText(/No response from address/)).toBeNull();
  expect(screen.getByText('Some registers could not be read. Available readings remain current.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Active energy & tariffs' }));
  expect(await screen.findByText('Imported energy T4')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Meter information & settings' }));
  expect(await screen.findByText('0x1112')).toBeTruthy();
});

beforeEach(() => {
  vi.clearAllMocks();
  useTranslationState.getState().setLanguage('en');
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  api.getDraft.mockResolvedValue(draft);
  api.baseline.mockResolvedValue({ ...draft, revision: 7, state: 'applied' });
  api.save.mockImplementation(async (_id, snapshot, metadata) => ({
    ...draft,
    snapshot: JSON.stringify(snapshot),
    presetProvenance: JSON.stringify({ editor: metadata }),
  }));
  api.validate.mockResolvedValue({ valid: true, errors: [] });
  api.review.mockResolvedValue({ draft: { ...draft, reviewedHash: 'reviewed' }, impacts: [] });
  api.publish.mockResolvedValue({ revision: 8, state: 'published' });
  api.manual.mockResolvedValue({ result: 'acknowledged' });
  api.diagnostics.mockReturnValue({
    isSuccess: true,
    data: {
      name: 'Workshop CC100',
      connectivity: 'online',
      capabilities: ['front-panel-v1'],
      incompatible: false,
      manualOutputChannelIds: [],
      channels: [{ id: 'output', samples: [{ kind: 'output', value: false, current: true }] }],
      configuration: { appliedRevision: 7, revisionMismatch: false, rejected: false },
    },
    refetch: vi.fn(),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* No layout in jsdom. */
      }
      unobserve() {
        /* No layout in jsdom. */
      }
      disconnect() {
        /* No layout in jsdom. */
      }
    },
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Missing test fixture value');
  return value;
}

describe('front panel', () => {
  it('exposes an interactive output switch and sends a manual command when clicked', async () => {
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    const control = await screen.findByRole('switch', { name: 'Switch DO1 Laser power' });
    await waitFor(() => expect(control.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(control);
    await waitFor(() =>
      expect(api.manual).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ channelId: 'output', action: 'set', value: true, expectedConfigurationRevision: 7 }),
      ),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('exposes an interactive input inversion switch in the terminal settings', async () => {
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Configure DI1' }));
    const control = await screen.findByRole('switch', { name: 'Invert input' });
    fireEvent.click(control);
    expect(control).toHaveProperty('checked', true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Door contact' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    await waitFor(() =>
      expect(api.save).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          logicalChannels: expect.arrayContaining([expect.objectContaining({ invert: true })]),
        }),
        expect.anything(),
        draft,
      ),
    );
  });

  it('shows every terminal and switches languages through the host store', async () => {
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    await screen.findByText('CC100 onboard I/O');
    for (const terminal of DIGITAL_TERMINALS) expect(screen.getByText(terminal.label)).toBeTruthy();
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText('Integrierte CC100-Ein- und Ausgänge')).toBeTruthy();
    expect(screen.getByText('Laser power')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('translates the shared bus baud rate while its drawer is open', async () => {
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'RS-485 port · 9600 E1' }));
    expect(await screen.findByText('Baud rate')).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText('Baudrate')).toBeTruthy();
    expect(document.body.textContent).not.toContain('!!!');
  });

  it('cancels a new device without changing the working configuration', async () => {
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Modbus device' }, { timeout: 10000 }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('retains the pending apply state when returning to the page', async () => {
    api.diagnostics.mockReturnValue({
      isSuccess: true,
      data: {
        connectivity: 'online',
        capabilities: ['front-panel-v1'],
        channels: [],
        configuration: {
          appliedRevision: 7,
          publishedRevision: 8,
          publishedState: 'published',
          revisionMismatch: false,
          rejected: false,
        },
      },
      refetch: vi.fn(),
    });
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.pending).toBe(true);
    expect(result.current.live.enabled).toBe(false);
  });

  it('keeps live commands on the applied channel and revision while edits are unapplied', async () => {
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    const configuration = required(result.current.configuration);
    act(() =>
      result.current.edit(
        updateTerminal(configuration, DIGITAL_TERMINALS[0], 'Door lock', {
          capabilities: ['output', 'pulse'],
          pulse: { durationMs: 3000 },
        }),
      ),
    );
    expect(result.current.dirty).toBe(true);
    act(() => result.current.live.command(required(result.current.applied).snapshot.logicalChannels[0], true));
    await waitFor(() =>
      expect(api.manual).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ channelId: 'output', action: 'set', value: true, expectedConfigurationRevision: 7 }),
      ),
    );
    expect(api.save).not.toHaveBeenCalled();
  });

  it('preserves a saved unapplied draft when another session applies a new revision', async () => {
    const savedDraft = {
      ...draft,
      presetProvenance: JSON.stringify({ editor: { names: { output: 'Saved draft name' }, presets: [] } }),
    };
    api.getDraft.mockResolvedValue(savedDraft);
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.configuration?.metadata.names.output).toBe('Saved draft name');
    act(() =>
      client.setQueryData(['wago', 'configuration-baseline', 1], {
        ...draft,
        presetProvenance: JSON.stringify({ editor: { names: { output: 'External applied name' }, presets: [] } }),
        revision: 8,
        state: 'applied',
      }),
    );
    await waitFor(() => expect(result.current.applied?.metadata.names.output).toBe('External applied name'));
    expect(result.current.configuration?.metadata.names.output).toBe('Saved draft name');
    expect(result.current.dirty).toBe(true);
  });

  describe('while another session applies a change', () => {
    const named = (name: string) => JSON.stringify({ editor: { names: { output: name }, presets: [] } });
    const theirs = { ...draft, presetProvenance: named('Their name'), updatedAt: '2026-09-30T11:00:00.000Z' };
    const theirDraft = () => {
      api.getDraft.mockResolvedValue(theirs);
      client.setQueryData(['wago', 'configuration-draft', 1], theirs);
    };
    /** Only the applied configuration arrives by live update; the panel has to fetch the draft itself. */
    const theirBaseline = () => {
      api.getDraft.mockResolvedValue(theirs);
      client.setQueryData(['wago', 'configuration-baseline', 1], { ...theirs, revision: 8, state: 'applied' });
    };
    /** Every state the panel rendered, so a warning that only flashes up is noticed too. */
    const open = async () => {
      const conflicts: boolean[] = [];
      const { result } = renderHook(
        () => {
          const panel = useFrontPanel(1);
          conflicts.push(panel.conflict);
          return panel;
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current.ready).toBe(true));
      const rename = (name: string) =>
        act(() => {
          const current = required(result.current.configuration);
          result.current.edit({ ...current, metadata: { ...current.metadata, names: { output: name } } });
        });
      return { result, conflicts, rename };
    };

    it.each([
      ['baseline first', [theirBaseline, theirDraft]],
      ['draft first', [theirDraft, theirBaseline]],
      ['only the baseline is pushed', [theirBaseline]],
    ] as const)('an idle panel follows without a conflict and can apply afterwards (%s)', async (_order, updates) => {
      const { result, conflicts, rename } = await open();
      for (const update of updates) {
        act(() => void update());
        await waitFor(() => expect(result.current.dirty).toBe(false));
      }
      await waitFor(() => expect(result.current.configuration?.metadata.names.output).toBe('Their name'));
      await waitFor(() => expect(client.getQueryData(['wago', 'configuration-draft', 1])).toEqual(theirs));

      rename('My name');
      expect(result.current).toMatchObject({ dirty: true, conflict: false });
      expect(conflicts).not.toContain(true);
      act(() => result.current.apply());
      await waitFor(() => expect(api.save).toHaveBeenCalledWith(1, snapshot, expect.anything(), theirs));
    });

    it('an idle panel keeps showing the applied configuration when a draft is only saved elsewhere', async () => {
      const { result, conflicts } = await open();
      act(() => void theirDraft());
      await waitFor(() => expect(result.current.configuration?.metadata.names.output).toBe('Laser power'));
      expect(result.current.dirty).toBe(false);
      expect(conflicts).not.toContain(true);
    });

    it('a panel whose edits were undone by hand counts as idle', async () => {
      const { result, rename } = await open();
      rename('My name');
      rename('Laser power');
      act(() => void theirBaseline());
      act(() => void theirDraft());
      await waitFor(() => expect(result.current.configuration?.metadata.names.output).toBe('Their name'));
      rename('My name');
      expect(result.current).toMatchObject({ dirty: true, conflict: false });
    });

    it('a panel with unapplied changes keeps them and shows the conflict', async () => {
      const { result, rename } = await open();
      rename('My name');
      act(() => void theirDraft());
      await waitFor(() => expect(result.current.conflict).toBe(true));
      act(() => void theirBaseline());
      await waitFor(() => expect(result.current.applied?.metadata.names.output).toBe('Their name'));
      expect(result.current).toMatchObject({ dirty: true, conflict: true });
      expect(result.current.configuration?.metadata.names.output).toBe('My name');
    });

    it('a saved draft that was never applied counts as unapplied changes from the start', async () => {
      api.getDraft.mockResolvedValue({ ...draft, presetProvenance: named('My saved name') });
      const { result } = await open();
      act(() => void theirBaseline());
      await waitFor(() => expect(result.current.applied?.metadata.names.output).toBe('Their name'));
      await waitFor(() => expect(result.current).toMatchObject({ dirty: true, conflict: true }));
      expect(result.current.configuration?.metadata.names.output).toBe('My saved name');
    });

    it('an open settings drawer notices that a draft it already knew was applied', async () => {
      api.getDraft.mockResolvedValue(draft);
      render(<FrontPanel controllerId={1} />, { wrapper });
      await screen.findByRole('button', { name: 'Add Modbus device' });
      // The panel has to take their draft as its base before the drawer opens.
      await act(async () => {
        theirDraft();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add Modbus device' }));
      await screen.findByRole('dialog');
      act(() => void theirBaseline());
      await screen.findByText(/Their name/);
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(await screen.findByText('The saved configuration changed while you were editing.')).toBeTruthy();
    });

    it('stays on the page and follows when the draft cannot be fetched again', async () => {
      const { result } = await open();
      const loads = api.getDraft.mock.calls.length;
      act(() => void theirBaseline());
      api.getDraft.mockRejectedValue(new Error('offline'));
      act(() => void client.invalidateQueries({ queryKey: ['wago', 'configuration-draft', 1] }));
      await waitFor(() => expect(api.getDraft.mock.calls.length).toBeGreaterThan(loads + 1));
      await waitFor(() => expect(client.getQueryState(['wago', 'configuration-draft', 1])?.status).toBe('error'));
      await waitFor(() => expect(result.current.configuration?.metadata.names.output).toBe('Their name'));
      expect(result.current).toMatchObject({ ready: true, loadError: false });
    });

    it('a panel whose edits were undone by hand follows after the applied configuration was unavailable', async () => {
      const { result, rename } = await open();
      rename('My name');
      rename('Laser power');
      const key = ['wago', 'configuration-baseline', 1];
      const query = client.getQueryCache().find({ queryKey: key });
      act(() => query?.setState({ status: 'error', error: new Error('unavailable') }));
      await waitFor(() => expect(result.current.loadError).toBe(true));
      act(() => void theirBaseline());
      await waitFor(() => expect(result.current.configuration?.metadata.names.output).toBe('Their name'));
      expect(result.current).toMatchObject({ dirty: false, conflict: false });
    });

    it('keeps an edit that arrives together with their change', async () => {
      const { result } = await open();
      act(() => {
        theirBaseline();
        const current = required(result.current.configuration);
        result.current.edit({ ...current, metadata: { ...current.metadata, names: { output: 'My name' } } });
      });
      await waitFor(() => expect(result.current.applied?.metadata.names.output).toBe('Their name'));
      expect(result.current.configuration?.metadata.names.output).toBe('My name');
    });

    it.each(['Done', 'Cancel'])('an open settings drawer counts as editing (%s)', async (button) => {
      render(<FrontPanel controllerId={1} />, { wrapper });
      fireEvent.click(await screen.findByRole('button', { name: 'Add Modbus device' }));
      await screen.findByRole('dialog');
      act(() => void theirBaseline());
      await screen.findByText(/Their name/);
      await waitFor(() => expect(client.getQueryData(['wago', 'configuration-draft', 1])).toEqual(theirs));

      fireEvent.click(screen.getByRole('button', { name: button }));
      if (button === 'Done') {
        // The drawer saved a copy from before their change: applying it would undo what they applied.
        expect(await screen.findByText('The saved configuration changed while you were editing.')).toBeTruthy();
        return;
      }
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      fireEvent.click(await screen.findByRole('button', { name: /^Configure DO1/ }));
      fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'My name' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await screen.findByText(/My name/);
      expect(screen.queryByText('The saved configuration changed while you were editing.')).toBeNull();
    });

    it('a restored working copy with unapplied changes shows the conflict', async () => {
      client.setQueryData(['wago', 'front-panel-working-copy', 1], {
        configuration: { snapshot, metadata: { names: { output: 'My name' }, presets: [] } },
        loadedDraft: draft,
      });
      api.getDraft.mockResolvedValue(theirs);
      const { result } = await open();
      expect(result.current).toMatchObject({ dirty: true, conflict: true });
    });
  });

  it('requires confirmation even without flow impacts and retains the revision acknowledgement wait', async () => {
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() =>
      result.current.edit(
        updateTerminal(required(result.current.configuration), DIGITAL_TERMINALS[0], 'Renamed output', {}),
      ),
    );
    act(() => result.current.apply());
    await waitFor(() => expect(result.current.review).not.toBeNull());
    expect(api.publish).not.toHaveBeenCalled();
    act(() => result.current.confirmApply());
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith(1, false, 'reviewed'));
    expect(api.validate).toHaveBeenCalledTimes(1);
    expect(api.save).toHaveBeenCalledWith(1, expect.anything(), expect.anything(), draft);
    await waitFor(() => expect(result.current.pending).toBe(true));
  });

  it('invalidates cached flow node previews once a front-panel publish succeeds', async () => {
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    const key = [...FLOW_NODE_PREVIEW_QUERY_KEY, 6, 'output.device.control', { controllerId: 1 }];
    client.setQueryData(key, { preview: [{ label: 'Channel', value: 'Old name' }] });
    act(() =>
      result.current.edit(
        updateTerminal(required(result.current.configuration), DIGITAL_TERMINALS[0], 'Renamed output', {}),
      ),
    );
    act(() => result.current.apply());
    await waitFor(() => expect(result.current.review).not.toBeNull());
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    act(() => result.current.confirmApply());
    await waitFor(() => expect(api.publish).toHaveBeenCalled());
    await waitFor(() => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
  });

  it.each([
    { value: true, current: true, label: 'HIGH (on)' },
    { value: false, current: true, label: 'LOW (off)' },
    { value: true, current: false, label: 'State unavailable' },
  ])('shows $label and allows confirmation regardless of output state', async ({ value, current, label }) => {
    const diagnostics = api.diagnostics();
    diagnostics.data.channels[0].samples[0] = { kind: 'output', value, current };
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    fireEvent.click(await screen.findByRole('button', { name: /^Configure DO1/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Changed label' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Apply configuration?' });
    expect(within(dialog).getByText(label)).toBeTruthy();
    expect(dialog.textContent).toContain('DO1 · Laser power');
    expect(api.publish).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole('button', { name: 'Apply to controller' });
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith(1, false, 'reviewed'));
  });

  it('cancels apply confirmation without publishing', async () => {
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.apply());
    await waitFor(() => expect(result.current.review).not.toBeNull());
    act(() => result.current.cancelReview());
    expect(result.current.review).toBeNull();
    expect(api.publish).not.toHaveBeenCalled();
  });

  async function openApplyReview() {
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    fireEvent.click(await screen.findByRole('button', { name: /^Configure DO1/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Changed label' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    return screen.findByRole('alertdialog', { name: 'Apply configuration?' });
  }

  it('closes the apply review with its Cancel button without publishing', async () => {
    const dialog = await openApplyReview();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('closes the idle apply review with Escape without publishing', async () => {
    const dialog = await openApplyReview();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('keeps the apply review open while publishing: Cancel is disabled and Escape is ignored', async () => {
    let finishPublish: (value: { revision: number; state: string }) => void = () => undefined;
    api.publish.mockImplementation(() => new Promise((resolve) => (finishPublish = resolve)));
    const dialog = await openApplyReview();
    const confirm = within(dialog).getByRole('button', { name: 'Apply to controller' });
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith(1, false, 'reviewed'));
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(cancel.hasAttribute('disabled')).toBe(true));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(cancel);
    expect(screen.getByRole('alertdialog', { name: 'Apply configuration?' })).toBeTruthy();
    await act(async () => finishPublish({ revision: 8, state: 'published' }));
  });

  it('closes the apply review when publishing fails, shows the error and keeps the unapplied edits', async () => {
    api.publish.mockRejectedValueOnce(new Error('Failed to publish WAGO command: Error: broker offline'));
    const dialog = await openApplyReview();
    const confirm = within(dialog).getByRole('button', { name: 'Apply to controller' });
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    const draftLoads = api.getDraft.mock.calls.length;
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(api.getDraft.mock.calls.length).toBeGreaterThan(draftLoads));
    expect(screen.getByText('Could not apply configuration')).toBeTruthy();
    expect(screen.getByText('Failed to publish WAGO command: Error: broker offline')).toBeTruthy();
    expect(screen.getByText('Unapplied changes')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Configure DO1.*Changed label/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    expect(await screen.findByRole('alertdialog', { name: 'Apply configuration?' })).toBeTruthy();
    expect(api.review).toHaveBeenCalledTimes(2);
  });

  it('keeps focus on Apply to controller while the review loads and returns it when the review closes', async () => {
    let finishReview: (value: unknown) => void = () => undefined;
    api.review.mockImplementationOnce(() => new Promise((resolve) => (finishReview = resolve)));
    render(<FrontPanel controllerId={1} />, { wrapper: wrapper });
    fireEvent.click(await screen.findByRole('button', { name: /^Configure DO1/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Changed label' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const trigger = screen.getByRole('button', { name: 'Apply to controller' });
    act(() => trigger.focus());
    fireEvent.click(trigger);
    await waitFor(() => expect(api.review).toHaveBeenCalledTimes(1));
    // A disabled button drops focus in the browser (jsdom keeps it), so this is what guards the focus return.
    expect(trigger.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(api.validate).toHaveBeenCalledTimes(1);
    expect(api.review).toHaveBeenCalledTimes(1);
    await act(async () => finishReview({ draft: { ...draft, reviewedHash: 'reviewed' }, impacts: [] }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Apply configuration?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply to controller' })),
    );
  });

  it('requires flow impact confirmation before publication', async () => {
    api.review.mockResolvedValue({
      draft: { ...draft, reviewedHash: 'reviewed' },
      impacts: [{ channelId: 'output', references: [{ resourceId: 1, nodeId: 'flow' }] }],
    });
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.apply());
    await waitFor(() => expect(result.current.review?.impacts).toHaveLength(1));
    expect(api.publish).not.toHaveBeenCalled();
    act(() => result.current.confirmApply());
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith(1, true, 'reviewed'));
  });

  it('discards persisted draft changes back to the applied configuration', async () => {
    api.getDraft.mockResolvedValue({
      ...draft,
      snapshot: JSON.stringify({ ...snapshot, logicalChannels: [] }),
    });
    const { result } = renderHook(() => useFrontPanel(1), { wrapper: wrapper });
    await waitFor(() => expect(result.current.dirty).toBe(true));
    await act(async () => {
      await result.current.discard();
    });
    await waitFor(() => expect(result.current.dirty).toBe(false));
    expect(api.save).toHaveBeenCalledWith(
      1,
      snapshot,
      { names: { output: 'Laser power' }, presets: [] },
      expect.objectContaining({ snapshot: JSON.stringify({ ...snapshot, logicalChannels: [] }) }),
    );
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('disables live commands when diagnostics fail or the runtime lacks support', async () => {
    api.diagnostics.mockReturnValue({ isSuccess: false, data: undefined, refetch: vi.fn() });
    const { result } = renderHook(() => useFrontPanel(1), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.live.enabled).toBe(false);
  });
});

describe('front panel page actions', () => {
  const dirtyDraft = { ...draft, snapshot: JSON.stringify({ ...snapshot, logicalChannels: [] }) };

  it('discards unapplied changes from the warning back to the applied configuration', async () => {
    api.getDraft.mockResolvedValue(dirtyDraft);
    render(<FrontPanel controllerId={1} />, { wrapper });
    await screen.findByText('Unapplied changes');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard unapplied changes?' });
    expect(api.save).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByText('Unapplied changes')).toBeNull());
    expect(api.save).toHaveBeenCalledWith(1, snapshot, expect.anything(), expect.anything());
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('disables Apply to controller without a spinner while discarding', async () => {
    api.getDraft.mockResolvedValue(dirtyDraft);
    let finishSave: (value: unknown) => void = () => undefined;
    api.save.mockImplementationOnce(() => new Promise((resolve) => (finishSave = resolve)));
    render(<FrontPanel controllerId={1} />, { wrapper });
    await screen.findByText('Unapplied changes');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard unapplied changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    // The discard confirmation stays open while discarding, so the page behind it is hidden from queries.
    const apply = screen.getByRole('button', { name: 'Apply to controller', hidden: true });
    expect(apply.hasAttribute('disabled')).toBe(true);
    expect(apply.hasAttribute('data-pending')).toBe(false);
    await act(async () => finishSave({ ...draft, revision: 7 }));
  });

  it('lists every reason the controller rejected the applied configuration', async () => {
    const diagnostics = api.diagnostics();
    api.diagnostics.mockReturnValue({
      ...diagnostics,
      data: {
        ...diagnostics.data,
        configuration: {
          ...diagnostics.data.configuration,
          rejected: true,
          rejectionErrors: [
            { path: '$.logicalChannels[0]', code: 'unsupported_capability' },
            { path: '$.physicalPoints[0]', code: 'unknown_terminal' },
          ],
        },
      },
    });
    render(<FrontPanel controllerId={1} />, { wrapper });
    expect(
      await screen.findByText('The controller rejected this configuration. Correct the settings and apply again.'),
    ).toBeTruthy();
    expect(
      screen.getByText('$.logicalChannels[0]: unsupported_capability, $.physicalPoints[0]: unknown_terminal'),
    ).toBeTruthy();
  });
});

describe('meter readings', () => {
  const withCapabilities = (capabilities: string[]) => {
    const diagnostics = api.diagnostics();
    api.diagnostics.mockReturnValue({ ...diagnostics, data: { ...diagnostics.data, capabilities } });
  };
  const enabledChannels = (value: { logicalChannels: Array<{ enabled?: false }> }) =>
    value.logicalChannels.filter((channel) => channel.enabled !== false).length;

  it('adds a meter with the recommended readings and switches readings per register and section', async () => {
    withCapabilities(['front-panel-v1', CHANNEL_ENABLED_CAPABILITY]);
    render(<FrontPanel controllerId={1} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Modbus device' }, { timeout: 10000 }));
    const dialog = await screen.findByRole('dialog');
    // The onboard output channel counts too.
    expect(within(dialog).getByText('11 of 256 channels enabled on this controller')).toBeTruthy();
    expect(within(dialog).getByRole('switch', { name: 'L2 voltage' })).toHaveProperty('checked', true);
    // The total current register stayed at 0 A under load on hardware, so it is not a recommended reading.
    expect(within(dialog).getByRole('switch', { name: 'Current' })).toHaveProperty('checked', false);
    const reactive = within(dialog).getByRole('switch', { name: 'Total reactive power' });
    expect(reactive).toHaveProperty('checked', false);
    fireEvent.click(reactive);
    expect(reactive).toHaveProperty('checked', true);
    expect(within(dialog).getByText('12 of 256 channels enabled on this controller')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enable section: Electrical measurements' }));
    expect(within(dialog).getByText('Electrical measurements (28 of 28 enabled)')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recommended readings only' }));
    expect(within(dialog).getByText('11 of 256 channels enabled on this controller')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable section: Electrical measurements' }));
    expect(within(dialog).getByText('Electrical measurements (0 of 28 enabled)')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Active power' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    const saved = api.save.mock.calls[0][1];
    expect(saved.logicalChannels).toHaveLength(132);
    // The output, total active power and the two energy counters.
    expect(enabledChannels(saved)).toBe(4);
  });

  it('adds only the recommended readings and locks the switches when the runtime cannot disable channels', async () => {
    render(<FrontPanel controllerId={1} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Modbus device' }, { timeout: 10000 }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot disable channels/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Recommended readings only' })).toHaveProperty('disabled', true);
    expect(within(dialog).queryByRole('button', { name: /^Enable section/ })).toBeNull();
    const voltage = within(dialog).getByRole('switch', { name: 'L2 voltage' });
    expect(voltage).toHaveProperty('checked', true);
    expect(voltage).toHaveProperty('disabled', true);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(within(dialog).getByText('11 von 256 Kanälen auf diesem Controller aktiviert')).toBeTruthy();
    expect(within(dialog).getByText(/Aktualisieren Sie die CC100-Laufzeit, um Kanäle zu deaktivieren/)).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('en'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    const saved = api.save.mock.calls[0][1];
    expect(saved.logicalChannels).toHaveLength(11);
    expect(enabledChannels(saved)).toBe(11);
  });

  it('shows disabled readings as disabled instead of a missing value', async () => {
    withCapabilities(['front-panel-v1', CHANNEL_ENABLED_CAPABILITY]);
    const configuration = addDevice(
      { snapshot: { version: 1, physicalPoints: [], logicalChannels: [] }, metadata: { names: {}, presets: [] } },
      'Hall meter',
      { disabledChannels: true },
    ).configuration;
    const meterDraft = {
      ...draft,
      snapshot: JSON.stringify(configuration.snapshot),
      presetProvenance: JSON.stringify({ editor: configuration.metadata }),
    };
    api.getDraft.mockResolvedValue(meterDraft);
    api.baseline.mockResolvedValue({ ...meterDraft, revision: 7, state: 'applied' });
    render(<FrontPanel controllerId={1} />, { wrapper });
    const card = (await screen.findByText('Hall meter')).closest('.card') ?? document.body;
    const row = (name: string) => required(within(card as HTMLElement).getByText(name).parentElement);
    expect(within(row('L2 voltage')).getByText('—')).toBeTruthy();
    expect(within(row('Total reactive power')).getByText('Disabled')).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(await within(card as HTMLElement).findAllByText('Deaktiviert')).not.toHaveLength(0);
  });

  /** Serves a configuration as both the saved draft and the applied revision. */
  const serve = (configuration: { snapshot: unknown; metadata: unknown }) => {
    const meterDraft = {
      ...draft,
      snapshot: JSON.stringify(configuration.snapshot),
      presetProvenance: JSON.stringify({ editor: configuration.metadata }),
    };
    api.getDraft.mockResolvedValue(meterDraft);
    api.baseline.mockResolvedValue({ ...meterDraft, revision: 7, state: 'applied' });
  };
  const emptyPanel = () => ({
    snapshot: { version: 1 as const, physicalPoints: [], logicalChannels: [] },
    metadata: { names: {}, presets: [] },
  });

  it('keeps a reading that a guard uses enabled and names the output that needs it', async () => {
    withCapabilities(['front-panel-v1', CHANNEL_ENABLED_CAPABILITY]);
    const { configuration: added, id } = addDevice(emptyPanel(), 'Hall meter', { disabledChannels: true });
    const power = required(deviceReadingChannels(added.snapshot, id).get('active-power'));
    serve(
      updateTerminal(added, DIGITAL_TERMINALS[0], 'Laser power', {
        capabilities: ['output', 'guard'],
        guard: { channelId: power, when: 'on' },
      }),
    );
    render(<FrontPanel controllerId={1} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Configure Hall meter' }, { timeout: 10000 }));
    const dialog = await screen.findByRole('dialog');
    const active = within(dialog).getByRole('switch', { name: 'Active power' });
    expect(active).toHaveProperty('checked', true);
    expect(active).toHaveProperty('disabled', true);
    const description = (active.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((part) => document.getElementById(part)?.textContent)
      .join(' ');
    expect(description).toContain('0x');
    expect(description).toContain('Stays enabled: used as guard or feedback by Laser power.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable section: Electrical measurements' }));
    expect(active).toHaveProperty('checked', true);
    expect(within(dialog).getByText('Electrical measurements (1 of 28 enabled)')).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(
      within(dialog).getByText(/Bleibt aktiviert: wird von Laser power als Freigabe oder Rückmeldung/),
    ).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('en'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to controller' }));
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    const saved = api.save.mock.calls[0][1];
    expect(saved.logicalChannels.find((channel: { id: string }) => channel.id === power).enabled).toBeUndefined();
  });

  /** Two meters on one custom copy of the 879-3020 map with every reading enabled: 262 of 256. */
  const overLimit = () => {
    let configuration = addDevice(emptyPanel(), 'First meter', { disabledChannels: true }).configuration;
    configuration = addDevice(configuration, 'Second meter', { disabledChannels: true }).configuration;
    const custom = duplicateProfile(BUILTIN_MODBUS_PROFILES[0], 'custom-meter');
    for (const device of required(configuration.snapshot.modbus).devices)
      configuration = saveDevice(configuration, device, busConnection(configuration.snapshot), custom, {
        disabledChannels: true,
        disabledReadings: new Set(),
      });
    return configuration;
  };

  it('offers to disable every unused reading of a custom map over the channel limit', async () => {
    withCapabilities(['front-panel-v1', CHANNEL_ENABLED_CAPABILITY]);
    serve(overLimit());
    render(<FrontPanel controllerId={1} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Configure First meter' }, { timeout: 10000 }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/^262 of 256 channels enabled on this controller\. Disable readings/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Recommended readings only' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable all unused readings' }));
    expect(within(dialog).getByText('131 of 256 channels enabled on this controller')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveProperty('disabled', false);
  });

  it('blocks saving over the channel limit when the runtime cannot disable readings', async () => {
    serve(overLimit());
    render(<FrontPanel controllerId={1} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Configure First meter' }, { timeout: 10000 }));
    const dialog = await screen.findByRole('dialog');
    const status = within(dialog).getByText(/^262 of 256 channels enabled/);
    expect(status.textContent).toContain('cannot disable readings');
    expect(status.textContent).toContain('Update the CC100 runtime');
    expect(status.textContent).not.toContain('Disable readings');
    expect(within(dialog).getByRole('button', { name: 'Disable all unused readings' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveProperty('disabled', true);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(
      within(dialog).getByText(/kann keine Messwerte deaktivieren, daher lässt sich dieses Gerät so nicht speichern/),
    ).toBeTruthy();
  });

  it('shows a reading without a channel as not configured rather than disabled', async () => {
    // An older runtime only gets the recommended readings, so the other registers have no channel.
    serve(addDevice(emptyPanel(), 'Hall meter').configuration);
    render(<FrontPanel controllerId={1} />, { wrapper });
    const card = (await screen.findByText('Hall meter')).closest('.card') ?? document.body;
    const row = (name: string) => required(within(card as HTMLElement).getByText(name).parentElement);
    expect(within(row('Total reactive power')).getByText('Not configured')).toBeTruthy();
    expect(within(card as HTMLElement).queryByText('Disabled')).toBeNull();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(await within(row('Gesamtblindleistung')).findByText('Nicht konfiguriert')).toBeTruthy();
  });

  it.each([
    [{ isSuccess: false, isError: false, data: undefined }, 'Checking the CC100 runtime on this controller'],
    [{ isSuccess: false, isError: true, data: undefined }, 'The controller status did not load'],
  ])('waits for the runtime capabilities before adding a meter (%j)', async (diagnostics, hint) => {
    api.diagnostics.mockReturnValue({ ...diagnostics, refetch: vi.fn() });
    render(<FrontPanel controllerId={1} />, { wrapper });
    const add = await screen.findByRole('button', { name: 'Add Modbus device' }, { timeout: 10000 });
    expect(add).toHaveProperty('disabled', true);
    expect(document.getElementById(add.getAttribute('aria-describedby') ?? '')?.textContent).toContain(hint);
    expect(screen.queryByText(/cannot disable channels/)).toBeNull();
  });
});
