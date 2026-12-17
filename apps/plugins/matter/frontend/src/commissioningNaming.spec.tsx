// @vitest-environment jsdom
// Step 4 of commissioning: naming the device and its parts (NodeLabel) where the device lets them be written.
import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSessionView } from './commissioning/api';
import { MatterApiError } from './matterApi';
import { status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const commissioning = vi.hoisted(() => ({ getCurrentSession: vi.fn(), finishSession: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./commissioning/api', async (original) => ({
  ...(await original<typeof import('./commissioning/api')>()),
  ...commissioning,
}));
vi.mock('./fabric-setup/api', () => ({ getCommissioningReadiness: async () => ({ state: 'ready' }) }));

configure({ testIdAttribute: 'data-cy' });

const session = (overrides: Partial<CommissioningSessionView> = {}): CommissioningSessionView => ({
  id: '11111111-1111-4111-8111-111111111111',
  state: 'running',
  step: 'pase',
  failure: null,
  attestation: null,
  overrideAvailable: false,
  nodeId: null,
  nodeLabel: null,
  labelWritable: false,
  endpoints: [],
  finished: false,
  startedAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:01.000Z',
  finishedAt: null,
  ...overrides,
});

const available = status({
  capabilities: {
    capabilities: [
      { family: 'commissioning', available: true },
      { family: 'inventory', available: true },
    ],
  },
});

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(available);
  api.getSettings.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  act(() => useTranslationState.setState({ language: 'en' }));
});

describe('naming and finishing', () => {
  type Part = CommissioningSessionView['endpoints'][number];
  const part = (endpointId: number, deviceTypeIds: number[], extra: Partial<Part> = {}): Part => ({
    endpointId,
    label: null,
    nodeLabel: null,
    labelWritable: true,
    deviceTypes: deviceTypeIds.map((deviceTypeId) => ({ deviceTypeId, revision: 1 })),
    profile: 'onOff',
    profiles: [],
    parentEndpointId: endpointId === 0 ? null : 0,
    ...extra,
  });
  const ROOT = 0x0016;
  const SOCKET = 0x010a;
  const finished = (endpoints: Part[]) =>
    session({ state: 'succeeded', step: 'completed', nodeId: '9', labelWritable: true, endpoints });
  const done = session({
    state: 'succeeded',
    step: 'completed',
    nodeId: '9',
    labelWritable: true,
    endpoints: [part(0, [ROOT], { profile: 'generic' }), part(1, [SOCKET]), part(2, [SOCKET])],
    attestation: { status: 'overridden', findings: ['PaaNotTrusted'] },
  });

  it('explains every field, the parts and attestation in plain words', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    renderMatter('/devices/new/matter/device');
    await screen.findByTestId('matter-finish-step');
    // Each help text belongs to its own field.
    expect(screen.getByTestId('matter-finish-name')).toHaveAccessibleDescription(
      expect.stringContaining('The name the device itself carries, for example "Laser cutter plug".'),
    );
    expect(screen.queryByTestId('matter-finish-location')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Names of its parts (optional)' })).toBeInTheDocument();
    expect(screen.getByTestId('matter-finish-endpoints-intro')).toHaveTextContent(
      'Saved on the device. A part without a name keeps its type.',
    );
    expect(screen.getByTestId('matter-finish-overridden')).toHaveTextContent('Added without verification');
  });

  it('labels two parts of the same type by type and distinct numbers, and leaves out the root part', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    renderMatter('/devices/new/matter/device');
    await screen.findByTestId('matter-finish-endpoints');
    expect(screen.getByLabelText('Socket (part 1)')).toBeInTheDocument();
    expect(screen.getByLabelText('Socket (part 2)')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-finish-endpoint-0')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Endpoint \d/)).not.toBeInTheDocument();
    const partFields = screen
      .getAllByRole('textbox')
      .filter((box) => box.dataset.cy?.startsWith('matter-finish-endpoint-'));
    expect(partFields).toHaveLength(2);
    for (const input of partFields) expect(input).toHaveAccessibleName(/^.+ \(part \d+\)$/);
  });

  it.each([
    ['a door lock', [part(1, [0x000a]), part(2, [SOCKET])], 'Door lock (part 1)'],
    [
      'an unknown type with profile generic',
      [part(1, [0xfff1], { profile: 'generic' }), part(2, [SOCKET])],
      'Unknown kind of part (part 1)',
    ],
    [
      'an unknown type with a known profile',
      // The profile's own wording ("Contact sensor"), not the device type's ("Door/window contact").
      [part(1, [0xfff1], { profile: 'contact' }), part(2, [SOCKET])],
      'Contact sensor (part 1)',
    ],
  ])('labels %s', async (_, endpoints, label) => {
    commissioning.getCurrentSession.mockResolvedValue(finished(endpoints));
    renderMatter('/devices/new/matter/device');
    await screen.findByTestId('matter-finish-endpoints');
    expect(screen.getByLabelText(label)).toBeInTheDocument();
  });

  it.each([
    ['parts whose name cannot be written', [part(1, [SOCKET], { labelWritable: false })]],
    [
      'root, aggregator, software updates and power source only',
      [
        part(0, [ROOT, 0x0012], { profile: 'generic' }),
        part(1, [0x000e], { profile: 'bridge_aggregator' }),
        part(2, [0x0011], { profile: 'generic' }),
      ],
    ],
    ['no parts at all', []],
  ])('shows no parts section for %s', async (_, endpoints) => {
    commissioning.getCurrentSession.mockResolvedValue(finished(endpoints));
    renderMatter('/devices/new/matter/device');
    await screen.findByTestId('matter-finish-step');
    expect(screen.queryByTestId('matter-finish-endpoints')).not.toBeInTheDocument();
  });

  it('offers no name field for a device that does not let its name be written', async () => {
    commissioning.getCurrentSession.mockResolvedValue(session({ state: 'succeeded', step: 'completed', nodeId: '9' }));
    commissioning.finishSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    expect(await screen.findByTestId('matter-finish-not-nameable')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-finish-name')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-finish-save')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('matter-finish-skip'));
    await waitFor(() => expect(commissioning.finishSession).toHaveBeenCalledWith(done.id, {}));
  });

  it('opens the part help from the keyboard', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    const help = await screen.findByRole('button', { name: 'What is a part?' });
    help.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/In Matter a part is called an endpoint/)).toBeInTheDocument();
  });

  it('writes the device name and the part names as labels and links to the device', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    commissioning.finishSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    expect(await screen.findByTestId('matter-finish-overridden')).toBeInTheDocument();
    await user.type(screen.getByTestId('matter-finish-name'), ' Lamp ');
    await user.type(screen.getByTestId('matter-finish-endpoint-2'), 'Right');
    await user.click(screen.getByTestId('matter-finish-save'));
    await waitFor(() =>
      expect(commissioning.finishSession).toHaveBeenCalledWith(done.id, {
        label: 'Lamp',
        endpoints: [{ endpointId: 2, label: 'Right' }],
      }),
    );
    await user.click(await screen.findByTestId('matter-finish-open-device'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/devices/matter/9'));
  });

  it('saves the typed name before it opens the device, so it is not dropped silently', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    commissioning.finishSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    await user.type(await screen.findByTestId('matter-finish-name'), ' Lamp ');
    await user.click(screen.getByTestId('matter-finish-open-device'));
    await waitFor(() => expect(commissioning.finishSession).toHaveBeenCalledWith(done.id, { label: 'Lamp' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/devices/matter/9'));
  });

  it('does not write back the names the device already has', async () => {
    commissioning.getCurrentSession.mockResolvedValue(
      session({
        state: 'succeeded',
        step: 'completed',
        nodeId: '9',
        nodeLabel: 'Old',
        labelWritable: true,
        endpoints: [part(1, [SOCKET], { label: 'Left', nodeLabel: 'Left' })],
      }),
    );
    commissioning.finishSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    expect(await screen.findByTestId('matter-finish-name')).toHaveValue('Old');
    expect(screen.getByTestId('matter-finish-endpoint-1')).toHaveValue('Left');
    await user.click(screen.getByTestId('matter-finish-save'));
    await waitFor(() => expect(commissioning.finishSession).toHaveBeenCalledWith(done.id, {}));
  });

  it('marks a name that is too long on its own field and does not save', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    await user.type(await screen.findByTestId('matter-finish-endpoint-1'), 'x'.repeat(33));
    expect(await screen.findByTestId('matter-finish-endpoint-1-error')).toHaveTextContent('Too long: 33 of 32 bytes.');
    expect(screen.queryByTestId('matter-finish-name-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('matter-finish-save')).toBeDisabled();
    expect(screen.getByText('Socket (part 1)')).toBeInTheDocument();
  });

  it('counts a name in bytes, as the device does: umlauts take two', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    // 30 characters, 33 bytes: a device refuses it.
    await user.type(await screen.findByTestId('matter-finish-name'), 'Küchentür Werkstatt Erdgeschoß');
    expect(screen.getByTestId('matter-finish-name-error')).toHaveTextContent('Too long: 33 of 32 bytes.');
    expect(screen.getByTestId('matter-finish-save')).toBeDisabled();
    await user.clear(screen.getByTestId('matter-finish-name'));
    await user.type(screen.getByTestId('matter-finish-name'), 'Küche');
    expect(screen.getByTestId('matter-finish-name-bytes')).toHaveTextContent('6 of 32 bytes used.');
    expect(screen.getByTestId('matter-finish-save')).toBeEnabled();
  });

  it('shows a Fixed Label only as the placeholder of a part without a NodeLabel, and does not write it', async () => {
    commissioning.getCurrentSession.mockResolvedValue(
      session({
        state: 'succeeded',
        step: 'completed',
        nodeId: '9',
        labelWritable: true,
        endpoints: [part(1, [SOCKET], { label: 'Relay 1', nodeLabel: null })],
      }),
    );
    commissioning.finishSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    const field = await screen.findByTestId('matter-finish-endpoint-1');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('placeholder', 'Relay 1');
    await user.click(screen.getByTestId('matter-finish-save'));
    await waitFor(() => expect(commissioning.finishSession).toHaveBeenCalledWith(done.id, {}));
  });

  it('shows a refused naming translated', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    commissioning.finishSession.mockRejectedValue(new MatterApiError('Raw.', 409, 'already_finished'));
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    await user.click(await screen.findByTestId('matter-finish-save'));
    expect(await screen.findByTestId('matter-finish-error')).toHaveTextContent('was already named');
  });

  it('can be skipped and then starts over for another device', async () => {
    commissioning.getCurrentSession.mockResolvedValue(done);
    commissioning.finishSession.mockResolvedValue(done);
    const user = userEvent.setup();
    renderMatter('/devices/new/matter/device');
    await user.click(await screen.findByTestId('matter-finish-skip'));
    await waitFor(() => expect(commissioning.finishSession).toHaveBeenCalledWith(done.id, {}));
    await user.click(await screen.findByTestId('matter-finish-another'));
    expect(await screen.findByTestId('matter-code-step')).toBeInTheDocument();
  });

  describe('what each part is and can do', () => {
    type Profile = Part['profiles'][number];
    const matched = (key: Profile['key'], group: Profile['group'], variant: string | null = null): Profile => ({
      key,
      group,
      labelKey: `profiles.${key}.label`,
      variant,
      variantLabelKey: variant ? `profiles.${key}.variants.${variant}` : null,
      support: 'supported',
      tested: 'not_tested',
      missing: [],
      safetyClass: 'non_safety',
      warning: null,
      commands: [],
    });
    const ELECTRICAL_SENSOR = 0x0510;
    // A plug with energy metering: a socket that switches, and a meter part. Each also matches the node-level groups.
    const plug = finished([
      part(0, [ROOT], { profile: 'generic', labelWritable: false }),
      part(1, [SOCKET], {
        profile: 'onOff',
        profiles: [matched('onOff', 'actuator', 'plug'), matched('reachability', 'reachability')],
      }),
      part(2, [ELECTRICAL_SENSOR], {
        profile: 'electricalPower',
        profiles: [
          matched('electricalPower', 'energy'),
          matched('electricalEnergy', 'energy'),
          matched('health', 'health'),
        ],
      }),
      part(3, [SOCKET], { profile: 'generic', profiles: [] }),
      // Only node-level profiles: nothing is left to show about the part itself.
      part(4, [SOCKET], {
        profile: 'generic',
        profiles: [matched('reachability', 'reachability'), matched('health', 'health')],
      }),
      // A profile chip but no capability (the device page's chip rule still applies).
      part(5, [SOCKET], { profile: 'onOff', profiles: [] }),
    ]);
    const capabilities = (endpointId: number) =>
      within(screen.getByTestId(`matter-finish-endpoint-${endpointId}-details`))
        .queryAllByTestId(`matter-finish-endpoint-${endpointId}-details-capability`)
        .map((chip) => chip.textContent);

    it('shows the capabilities in catalogue order, worded as on the device page, without the node-level ones', async () => {
      commissioning.getCurrentSession.mockResolvedValue(plug);
      renderMatter('/devices/new/matter/device');
      await screen.findByTestId('matter-finish-endpoints');
      expect(capabilities(1)).toEqual(['Switch (On/Off) · Plug']);
      expect(capabilities(2)).toEqual(['Power', 'Energy']);
      const group = screen.getByTestId('matter-finish-endpoints');
      expect(within(group).queryByText('Reachability')).not.toBeInTheDocument();
      expect(within(group).queryByText('Health')).not.toBeInTheDocument();
    });

    it('shows the profile chip only where it adds to the type label, as the device page does', async () => {
      commissioning.getCurrentSession.mockResolvedValue(plug);
      renderMatter('/devices/new/matter/device');
      await screen.findByTestId('matter-finish-endpoints');
      // "Socket" does not say it switches; "Energy meter" already says what the power profile would.
      expect(screen.getByTestId('matter-finish-endpoint-1-details-profile')).toHaveTextContent(/^Switch$/);
      expect(screen.queryByTestId('matter-finish-endpoint-2-details-profile')).not.toBeInTheDocument();
      expect(screen.getByTestId('matter-finish-endpoint-5-details-profile')).toHaveTextContent(/^Switch$/);
      expect(capabilities(5)).toEqual([]);
      expect(screen.getByTestId('matter-finish-endpoint-5')).toHaveAccessibleDescription(
        expect.stringContaining('Switch'),
      );
      expect(screen.getByTestId('matter-finish-endpoint-5')).not.toHaveAccessibleDescription(/Capabilities/);
      expect(screen.getByLabelText('Energy meter (part 2)')).toBeInTheDocument();
    });

    it('reads what the part is as the field description, and keeps the type label as its name', async () => {
      commissioning.getCurrentSession.mockResolvedValue(plug);
      renderMatter('/devices/new/matter/device');
      await screen.findByTestId('matter-finish-endpoints');
      const socket = screen.getByTestId('matter-finish-endpoint-1');
      expect(socket).toHaveAccessibleName('Socket (part 1)');
      expect(socket).toHaveAccessibleDescription(
        expect.stringContaining('Switch. Capabilities: Switch (On/Off) · Plug'),
      );
      expect(screen.getByTestId('matter-finish-endpoint-2')).toHaveAccessibleDescription(
        expect.stringContaining('Capabilities: Power, Energy'),
      );
    });

    it.each([3, 4])(
      'shows nothing extra for part %i, which has no profile chip and no part-level capabilities',
      async (endpointId) => {
        commissioning.getCurrentSession.mockResolvedValue(plug);
        renderMatter('/devices/new/matter/device');
        await screen.findByTestId('matter-finish-endpoints');
        const field = screen.getByTestId(`matter-finish-endpoint-${endpointId}`);
        expect(field).toBeInTheDocument();
        expect(screen.queryByTestId(`matter-finish-endpoint-${endpointId}-details`)).not.toBeInTheDocument();
        expect(field).not.toHaveAccessibleDescription(/Capabilities|Switch/);
      },
    );

    it('says it in German with the catalogue labels', async () => {
      act(() => useTranslationState.setState({ language: 'de' }));
      commissioning.getCurrentSession.mockResolvedValue(plug);
      renderMatter('/devices/new/matter/device');
      await screen.findByTestId('matter-finish-endpoints');
      expect(capabilities(1)).toEqual(['Schalter (Ein/Aus) · Steckdose']);
      expect(capabilities(2)).toEqual(['Leistung', 'Energie']);
      expect(screen.getByTestId('matter-finish-endpoint-1-details-profile')).toHaveTextContent(/^Schalter$/);
      expect(screen.getByTestId('matter-finish-endpoint-1')).toHaveAccessibleDescription(
        expect.stringContaining('Schalter. Fähigkeiten: Schalter (Ein/Aus) · Steckdose'),
      );
      expect(screen.getByTestId('matter-finish-endpoint-2')).toHaveAccessibleDescription(
        expect.stringContaining('Fähigkeiten: Leistung, Energie'),
      );
    });
  });
});
