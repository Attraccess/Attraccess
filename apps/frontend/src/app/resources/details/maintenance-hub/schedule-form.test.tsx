import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleForm } from './schedule-form';
import type { Props as SelectProps } from '../../../../components/select';

const create = vi.fn();
const update = vi.fn();
const state = vi.hoisted(() => ({
  existing: undefined as unknown,
  error: undefined as Error | undefined,
  updateError: undefined as Error | undefined,
  onSuccess: () => undefined as void,
  invalidate: vi.fn(),
  client: undefined as unknown,
}));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => state.client,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetMaintenanceSchedule: () => ({ data: state.existing }),
  useCreateMaintenanceSchedule: (_mutationKey: unknown, options: { onSuccess: () => void }) => {
    state.onSuccess = options.onSuccess;
    return { mutate: create, error: state.error };
  },
  useUpdateMaintenanceSchedule: () => ({ mutate: update, error: state.updateError }),
}));
vi.mock('../operating-readiness', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../operating-readiness')>()),
  useOperatingTrackingReadiness: () => 'missing',
}));
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../../../../components/select', () => ({
  Select: ({ label, value, onChange, items }: SelectProps) => (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange?.(event.target.value)}>
        {items.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.existing = undefined;
  state.error = undefined;
  state.updateError = undefined;
  const client = new QueryClient();
  client.invalidateQueries = state.invalidate;
  state.client = client;
});

describe('operating-duration maintenance schedule form', () => {
  it('keeps session duration as the default without showing tracking guidance', async () => {
    render(<ScheduleForm resourceId={42} supportsOperatingDuration onSaved={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText('Duration basis')).toHaveValue('SESSION_DURATION');
    expect(screen.queryByText('Tracking not configured')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ durationBasis: 'SESSION_DURATION' }) }),
    );
  });

  it('allows saving an enabled operating schedule before a source is configured', async () => {
    render(<ScheduleForm resourceId={42} supportsOperatingDuration onSaved={vi.fn()} onCancel={vi.fn()} />);
    await userEvent.selectOptions(screen.getByLabelText('Duration basis'), 'ATTRIBUTABLE_OPERATING_DURATION');
    expect(screen.getByText('Tracking not configured')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set up operating/idle signals' })).toHaveAttribute(
      'href',
      '/resources/42/flows',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({ durationBasis: 'ATTRIBUTABLE_OPERATING_DURATION', enabled: true }),
      }),
    );
  });
});

it.each(['USAGE_COUNT', 'TIME_INTERVAL'] as const)('saves %s schedules with their own thresholds', async (type) => {
  const saved = vi.fn();
  render(<ScheduleForm resourceId={42} supportsOperatingDuration={false} onSaved={saved} onCancel={vi.fn()} />);
  await userEvent.selectOptions(screen.getByLabelText('Trigger type'), type);
  const label = type === 'USAGE_COUNT' ? 'Sessions threshold' : 'Duration';
  fireEvent.change(screen.getByLabelText(label), { target: { value: '12' } });
  if (type === 'TIME_INTERVAL') await userEvent.selectOptions(screen.getByLabelText('Unit'), 'DAYS');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(create).toHaveBeenCalledWith({
    path: { resourceId: 42 },
    body: {
      name: undefined,
      triggerType: type,
      enabled: true,
      durationBasis: 'SESSION_DURATION',
      ...(type === 'USAGE_COUNT'
        ? { usageCountConfig: { thresholdSessions: 12 } }
        : { timeIntervalConfig: { duration: 12, unit: 'DAYS' } }),
    },
  });
  act(() => state.onSuccess());
  expect(saved).toHaveBeenCalledOnce();
  expect(state.invalidate).toHaveBeenCalled();
});
it('loads an existing schedule and updates it while retaining its trigger configuration', async () => {
  state.existing = {
    name: 'Daily check',
    triggerType: 'TIME_INTERVAL',
    enabled: false,
    timeIntervalConfig: { duration: 2, unit: 'DAYS' },
  };
  const cancel = vi.fn();
  render(<ScheduleForm resourceId={42} scheduleId={5} supportsOperatingDuration onSaved={vi.fn()} onCancel={cancel} />);
  expect(screen.getByLabelText('Name')).toHaveValue('Daily check');
  expect(screen.getByLabelText('Duration')).toHaveValue(2);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(update).toHaveBeenCalledWith({
    path: { resourceId: 42, scheduleId: 5 },
    body: {
      name: 'Daily check',
      triggerType: 'TIME_INTERVAL',
      enabled: false,
      durationBasis: 'SESSION_DURATION',
      timeIntervalConfig: { duration: 2, unit: 'DAYS' },
    },
  });
  expect(create).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(cancel).toHaveBeenCalledOnce();
});
it('rejects nonpositive thresholds and displays API failures', async () => {
  state.error = new Error('Connection unavailable');
  render(<ScheduleForm resourceId={42} supportsOperatingDuration onSaved={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '0' } });
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText("Couldn't save schedule")).toBeTruthy();
  expect(screen.getByText('Connection unavailable')).toBeTruthy();
});

/** The generic save alert has no alert role, so find it from its title. */
const alertTitled = (title: string) => screen.getByText(title).closest('.alert') as HTMLElement;

const savePaths = [
  { path: 'create', scheduleId: undefined },
  { path: 'update', scheduleId: 5 },
];

/** Fails the save of the given path (create without a schedule id, update with one). */
const failSave = (scheduleId: number | undefined, error: Error) => {
  if (scheduleId) state.updateError = error;
  else state.error = error;
};

const renderForm = (scheduleId: number | undefined) =>
  render(
    <ScheduleForm
      resourceId={42}
      scheduleId={scheduleId}
      supportsOperatingDuration
      onSaved={vi.fn()}
      onCancel={vi.fn()}
    />,
  );

it.each(savePaths)('keeps the save error alert for a 403 without a license code ($path)', ({ scheduleId }) => {
  failSave(scheduleId, Object.assign(new Error('Forbidden'), { status: 403, body: {} }));
  renderForm(scheduleId);
  expect(alertTitled("Couldn't save schedule").textContent).toContain('Forbidden');
  expect(screen.queryByText('Blocked by the license')).toBeNull();
});

it.each(
  savePaths.flatMap((save) => [
    {
      ...save,
      user: 'settings manager',
      permissions: ['system.settings.manage'],
      fix: 'Add a license key that includes maintenance',
    },
    { ...save, user: 'other user', permissions: [], fix: 'Ask an administrator' },
  ]),
)('shows the license message inline when saving is refused ($path, $user)', ({ scheduleId, permissions, fix }) => {
  (state.client as QueryClient).setQueryData(UseGetCurrentKeyFn(), { id: 1, effectivePermissions: permissions });
  failSave(
    scheduleId,
    Object.assign(new Error('Forbidden'), {
      status: 403,
      body: { code: LicenseRefusalCode.ModuleMissing, modules: ['maintenance'] },
    }),
  );
  renderForm(scheduleId);
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toContain('Blocked by the license');
  expect(alert.textContent).toContain('The license does not include maintenance');
  expect(alert.textContent).toContain(fix);
  expect(document.body.textContent).not.toMatch(/Couldn't save schedule|Forbidden|LICENSE_|try again/i);
  const link = screen.queryByRole('link', { name: 'Open license settings' });
  if (permissions.length) expect(link?.getAttribute('href')).toBe('/settings/general');
  else expect(link).toBeNull();
});
