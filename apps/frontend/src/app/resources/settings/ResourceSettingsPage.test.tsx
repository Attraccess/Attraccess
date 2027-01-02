import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Resource } from '@attraccess/react-query-client';
import { ResourceSettingsPage } from './ResourceSettingsPage';

const state = vi.hoisted(() => ({
  resource: { id: 1, name: 'Original', type: 'machine' } as Resource,
  mutate: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  topic: 'details',
  groupKeys: [] as string[],
  pluginGroups: [] as { key: string; label: string; items: { key: string; content?: React.ReactNode }[] }[],
  options: {} as { onSuccess: (resource: Resource) => void; onError: (error: unknown) => void },
}));

vi.mock('../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('react-router-dom', () => ({ useParams: () => ({ id: '1' }), Navigate: () => null }));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key }) }))()),
  ...(await (() => ({ PageHeader: () => null }))()),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: state.setQueryData, invalidateQueries: state.invalidateQueries }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetOneResourceById: () => ({ data: state.resource, isLoading: false, error: null }),
  useUpdateOneResource: (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.mutate, isPending: false };
  },
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));

vi.mock('../../../components/settingsDirectory', () => ({
  SettingsDirectory: ({
    groups,
  }: {
    groups: { key: string; items: { key: string; content?: React.ReactNode }[] }[];
  }) => {
    state.groupKeys = groups.map((group) => group.key);
    const items = groups.flatMap((group) => group.items);
    return items.find((item) => item.key === state.topic)?.content;
  },
}));
vi.mock('../../plugins/useResourcePluginSettingsGroups', () => ({
  useResourcePluginSettingsGroups: () => state.pluginGroups,
}));
vi.mock('../editModal/tabs/shared', () => ({
  SharedDataTab: ({
    formData,
    setField,
  }: {
    formData: { name: string };
    setField: (field: 'name', value: string) => void;
  }) => <input aria-label="Name" value={formData.name} onChange={(event) => setField('name', event.target.value)} />,
}));
vi.mock('../editModal/tabs/machine', () => ({ MachineTab: () => null }));
vi.mock('../editModal/tabs/door', () => ({ DoorTab: () => null }));
vi.mock('../editModal/tabs/retraining', () => ({ RetrainingTab: () => null }));
vi.mock('../editModal/tabs/supervision', () => ({ SupervisionTab: () => null }));
vi.mock('../editModal/resourceMetadataEditor', () => ({ ResourceMetadataEditor: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  state.topic = 'details';
  state.pluginGroups = [];
  state.resource = { id: 1, name: 'Original', type: 'machine' } as Resource;
});

it('keeps edits made during an in-flight save and allows saving them next', () => {
  render(<ResourceSettingsPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Submitted' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  expect(state.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ body: expect.objectContaining({ name: 'Submitted' }) }),
  );

  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Later edit' } });
  act(() => state.options.onSuccess({ ...state.resource, name: 'Submitted' }));
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Later edit');
  expect(screen.getByRole('button', { name: 'save' })).toBeEnabled();

  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  expect(state.mutate).toHaveBeenLastCalledWith(
    expect.objectContaining({ body: expect.objectContaining({ name: 'Later edit' }) }),
  );
});

it('lists the plugin groups after the core groups', () => {
  state.pluginGroups = [{ key: 'plugin:reservations:settings', label: 'Reservations', items: [] }];
  render(<ResourceSettingsPage />);
  expect(state.groupKeys).toEqual(['general', 'access', 'automation', 'plugin:reservations:settings']);
});

it.each([
  ['keeps access only on a door', 'door', true],
  ['drops access only on a machine', 'machine', false],
])('%s when saving', (_name, type, accessOnly) => {
  state.resource = { id: 1, name: 'Side', type, accessOnly: true } as Resource;
  render(<ResourceSettingsPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Side door' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));

  expect(state.mutate).toHaveBeenCalledWith(expect.objectContaining({ body: expect.objectContaining({ accessOnly }) }));
});

it.each([
  ['keep-running', 'keep-running'],
  [undefined, 'request-maintenance'],
])('saves %s as "%s" for a failed session end when something else was edited', (failedSessionEndAction, saved) => {
  state.resource = { id: 1, name: 'Saw', type: 'machine', failedSessionEndAction } as Resource;
  render(<ResourceSettingsPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Band saw' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));

  expect(state.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ body: expect.objectContaining({ name: 'Band saw', failedSessionEndAction: saved }) }),
  );
});

const gracePeriod = () => screen.getByRole('spinbutton', { name: /healthNotifications\.gracePeriod\.label/ });
const enterGracePeriod = (value: string) => fireEvent.change(gracePeriod(), { target: { value } });
const showGracePeriod = (seconds: number) => {
  state.topic = 'healthNotifications';
  state.resource = {
    id: 1,
    name: 'Printer',
    type: 'machine',
    healthNotificationGracePeriodSeconds: seconds,
  } as Resource;
  render(<ResourceSettingsPage />);
};

it('shows 60 seconds for a resource without a grace period', () => {
  state.topic = 'healthNotifications';
  state.resource = { id: 1, name: 'Printer', type: 'machine' } as Resource;
  render(<ResourceSettingsPage />);

  expect(gracePeriod()).toHaveValue(60);
});

it('saves an edited health notification grace period as a number', () => {
  showGracePeriod(90);
  expect(gracePeriod()).toHaveValue(90);

  enterGracePeriod('0');
  fireEvent.click(screen.getByRole('button', { name: 'save' }));

  expect(state.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ body: expect.objectContaining({ healthNotificationGracePeriodSeconds: 0 }) }),
  );
});

it.each(['', '-1', '1.5', '86401'])('does not save the grace period "%s"', (value) => {
  showGracePeriod(60);

  enterGracePeriod(value);
  fireEvent.click(screen.getByRole('button', { name: 'save' }));

  expect(state.mutate).not.toHaveBeenCalled();
  expect(state.error).toHaveBeenCalledWith({ title: 'inputs.healthNotifications.gracePeriod.invalid' });
});

it('keeps the grace period as typed while it is edited', () => {
  showGracePeriod(100);
  const field = gracePeriod() as HTMLInputElement;

  // Deleting the leading digit of 100 must not turn "00" into "0", or typing "2" saves 2 instead of 200.
  enterGracePeriod('00');
  expect(field.value).toBe('00');
  enterGracePeriod('200');
  fireEvent.click(screen.getByRole('button', { name: 'save' }));

  expect(state.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ body: expect.objectContaining({ healthNotificationGracePeriodSeconds: 200 }) }),
  );
});

it('marks an invalid grace period at the field', () => {
  showGracePeriod(60);
  expect(screen.queryByText('inputs.healthNotifications.gracePeriod.invalid')).toBeNull();

  enterGracePeriod('86401');

  expect(gracePeriod()).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText('inputs.healthNotifications.gracePeriod.invalid')).toBeTruthy();
});

it('says that the image was refused, and keeps the reason of any other failed save', () => {
  render(<ResourceSettingsPage />);
  state.options.onError({ status: 413, message: 'Payload Too Large' });
  expect(state.error).toHaveBeenLastCalledWith(
    expect.objectContaining({ description: 'update.error.toast.imageRefused' }),
  );
  state.options.onError(new Error('offline'));
  expect(state.error).toHaveBeenLastCalledWith(
    expect.objectContaining({ description: 'update.error.toast.description offline' }),
  );
});
