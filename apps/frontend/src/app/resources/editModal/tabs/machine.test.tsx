import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Resource } from '@attraccess/react-query-client';
import { MachineTab } from './machine';
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));

type Warning = {
  flowId: number;
  flowName: string;
  flowScope: 'resource' | 'global';
  triggerNodeId: string;
  triggerType: string;
  effectNodes: { nodeId: string; nodeType: string }[];
};

const state = vi.hoisted(() => ({
  activeSessionCount: 0,
  warnings: [] as Warning[],
  warningsFailed: false,
  warningsEnabled: [] as boolean[],
  modules: [] as string[],
  valid: true,
  licenseFailed: false,
  hasIpad: false,
}));

vi.mock('@attraccess/react-query-client', () => ({
  FailedSessionEndAction: {
    START_MAINTENANCE: 'start-maintenance',
    REQUEST_MAINTENANCE: 'request-maintenance',
    KEEP_RUNNING: 'keep-running',
  },
  useGetLicenseInformation: () => ({
    data: state.licenseFailed ? undefined : { valid: state.valid, modules: state.modules },
  }),
  useResourceUsageGetActiveSession: () => ({
    data: { activeSessionCount: state.activeSessionCount },
  }),
  // Behaves like react-query: a disabled query has no data.
  useGetSharedMachineFlowWarnings: (_: unknown, __: unknown, options: { enabled: boolean }) => {
    state.warningsEnabled.push(options.enabled);
    if (!options.enabled) return { data: undefined, isError: false };
    return state.warningsFailed ? { data: undefined, isError: true } : { data: state.warnings, isError: false };
  },
  // An iPad belongs to the flows of machine 5 only.
  useResourceFailedSessionEndRule: ({ path }: { path: { resourceId: number } }) => ({
    data: { ipads: state.hasIpad && path.resourceId === 5 ? [{ id: 1, name: 'Laser iPad' }] : [] },
  }),
  useGetNodeSchemas: () => ({
    data: [{ type: 'plugin.lights.switch', label: 'Switch lights' }],
  }),
}));

// The tab's own texts show their keys (with the count); flow node titles keep their real texts.
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>();
  const { default: editorEn } = await import('../resourceEditModal.en.json');
  const t = (key: string, params?: { count: number }) => (params ? `${key} ${params.count}` : key);
  return {
    ...original,
    useTranslations: (modules: Parameters<typeof original.useTranslations>[0]) =>
      modules.en === editorEn ? { t, tExists: () => true } : original.useTranslations(modules),
  };
});

const stopWarning: Warning = {
  flowId: 3,
  flowName: 'Main flow',
  flowScope: 'resource',
  triggerNodeId: 'a',
  triggerType: 'input.resource.usage.stopped',
  effectNodes: [
    { nodeId: 'b', nodeType: 'output.device.control' },
    { nodeId: 'c', nodeType: 'plugin.lights.switch' },
    { nodeId: 'd', nodeType: 'plugin.unknown.node' },
  ],
};

function mount(maxParallelSessions: number) {
  const setField = vi.fn();
  render(
    <MachineTab
      formData={{ allowTakeOver: false, maxParallelSessions }}
      setField={setField}
      resource={{ id: 5 } as Resource}
    />,
  );
  return setField;
}

describe('MachineTab maintenance check', () => {
  beforeEach(() => {
    state.warnings = [];
    state.modules = ['maintenance'];
    state.valid = true;
    state.licenseFailed = false;
  });
  const toggle = () => screen.queryByRole('switch', { name: /inputs.machine.maintenanceCheck.label/ });

  it('is on by default and saves what the admin chooses', () => {
    const setField = mount(1);
    expect(toggle()).toBeChecked();
    fireEvent.click(toggle() as HTMLElement);
    expect(setField).toHaveBeenLastCalledWith('askMaintenanceCheckOnSessionEnd', false);
  });

  it('is only shown with the maintenance license', () => {
    state.modules = [];
    mount(1);
    expect(toggle()).toBeNull();
  });

  it('is hidden for an invalid key that lists maintenance', () => {
    state.valid = false;
    mount(1);
    expect(toggle()).toBeNull();
  });

  it('is hidden when the license failed to load', () => {
    state.licenseFailed = true;
    mount(1);
    expect(toggle()).toBeNull();
  });
});

describe('MachineTab setting for a failed session end', () => {
  beforeEach(() => {
    state.warnings = [];
    state.modules = ['maintenance'];
    state.valid = true;
    state.licenseFailed = false;
  });
  const choice = (action: string) =>
    screen.queryByRole('radio', { name: new RegExp(`failedEnd.options.${action}.label`) });

  it('is fixed by an iPad of this machine', () => {
    state.hasIpad = true;
    mount(1);
    state.hasIpad = false;
    expect(choice('keep-running')).toBeChecked();
    expect(choice('start-maintenance')).toBeDisabled();
  });

  it('is semi-automatic by default and saves what the admin chooses', () => {
    const setField = mount(1);
    expect(choice('request-maintenance')).toBeChecked();
    fireEvent.click(choice('start-maintenance') as HTMLElement);
    expect(setField).toHaveBeenLastCalledWith('failedSessionEndAction', 'start-maintenance');
    fireEvent.click(choice('keep-running') as HTMLElement);
    expect(setField).toHaveBeenLastCalledWith('failedSessionEndAction', 'keep-running');
  });

  it('is only shown with the maintenance license', () => {
    state.modules = [];
    mount(1);
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('MachineTab max parallel sessions', () => {
  beforeEach(() => {
    state.activeSessionCount = 0;
    state.warnings = [];
    state.warningsFailed = false;
    state.warningsEnabled = [];
    state.modules = [];
  });

  it('sets the clamped limit', () => {
    const setField = mount(1);
    const input = screen.getAllByRole('spinbutton')[0];
    fireEvent.change(input, { target: { value: '5' } });
    expect(setField).toHaveBeenLastCalledWith('maxParallelSessions', 5);
    fireEvent.change(input, { target: { value: '5000' } });
    expect(setField).toHaveBeenLastCalledWith('maxParallelSessions', 1000);
    fireEvent.change(input, { target: { value: '0' } });
    expect(setField).toHaveBeenLastCalledWith('maxParallelSessions', 1);
  });

  it('warns when the limit is below the number of active sessions', () => {
    state.activeSessionCount = 3;
    mount(2);
    expect(screen.getByText('inputs.machine.maxParallelSessions.belowActiveHint 3')).toBeInTheDocument();
    // Part of the field's description, so screen readers announce it with the input.
    expect(screen.getAllByRole('spinbutton')[0]).toHaveAccessibleDescription(
      /inputs\.machine\.maxParallelSessions\.belowActiveHint 3/,
    );
  });

  it('shows no hint for a sufficient limit and does not check the flows at limit 1', () => {
    state.activeSessionCount = 1;
    state.warnings = [stopWarning];
    mount(1);
    expect(screen.queryByText(/belowActiveHint/)).not.toBeInTheDocument();
    expect(screen.queryByText(/flowsWarning/)).not.toBeInTheDocument();
    expect(state.warningsEnabled).not.toContain(true);
  });

  it('lists each trigger with its effects, titled like the flow editor, and opens the flow in a new tab', () => {
    state.warnings = [stopWarning];
    mount(3);
    expect(screen.getByText('inputs.machine.maxParallelSessions.flowsWarningTitle')).toBeInTheDocument();
    // Core titles from the flow editor translations, plugin titles from the schema label, else the raw type.
    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Main flow: Usage stopped → Control device, Switch lights, plugin.unknown.node',
    );
    const link = screen.getByRole('link');
    expect(link).toHaveAccessibleName('Main flow');
    expect(link).toHaveAttribute('href', '/resources/5/flows/3');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('links each entry to its own flow, a global one to the global flow editor', () => {
    state.warnings = [
      stopWarning,
      { ...stopWarning, flowId: 7, flowName: 'Power off all', flowScope: 'global', triggerNodeId: 'g' },
    ];
    mount(3);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent(/^Main flow: Usage stopped/);
    expect(items[1]).toHaveTextContent(/^Power off all: Usage stopped/);
    expect(screen.getByRole('link', { name: 'Power off all' })).toHaveAttribute('href', '/devices/flows/7');
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('shows the generic flow warning without a list when the check fails', () => {
    state.warningsFailed = true;
    mount(3);
    expect(screen.getByText('inputs.machine.maxParallelSessions.flowsWarning')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'inputs.machine.maxParallelSessions.flowsWarningOpen' })).toHaveAttribute(
      'href',
      '/resources/5/flows',
    );
  });

  it('shows no flow warning when no flow is affected', () => {
    mount(3);
    expect(screen.queryByText(/flowsWarning/)).not.toBeInTheDocument();
  });
});
