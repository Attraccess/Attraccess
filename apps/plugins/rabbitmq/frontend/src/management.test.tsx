import {
  configure,
  act,
  cleanup,
  fireEvent,
  render as rtlRender,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RabbitmqStatusPanel } from './detection/RabbitmqStatusPanel';
import { RabbitmqUserPanel } from './users/RabbitmqUserPanel';
import { RabbitmqUserFormModal } from './users/RabbitmqUserFormModal';
import { RabbitmqPermissionsModal } from './users/permissions/RabbitmqPermissionsModal';
import { useDetection, type RabbitmqDetectionResult } from './detection/detection';
import { DEFAULT_MQTT_PERMISSIONS } from './users/users-api';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';

// Coverage instrumentation plus parallel nx tasks make renders slow.
configure({ asyncUtilTimeout: 10_000 });

/** The panels' tables keep their sort and search in the URL. */
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });
const request = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/plugins-frontend-sdk', () => ({
  createPluginApiClient: (base: string) => ({
    request: (path: string, options: unknown) => request(base + path, options),
  }),
}));
const detected: RabbitmqDetectionResult = {
  mqttServerId: 1,
  isRabbitMQ: true,
  reachable: true,
  authOk: true,
  rabbitmqVersion: '4.1',
  managementVersion: '4.1.1',
  managementApi: 'https://broker.test:15671',
  checkedAt: '2026-09-22',
  error: null,
};
const user = { name: 'sensor', tags: ['management'], permissions: [{ vhost: '/', ...DEFAULT_MQTT_PERMISSIONS }] };
beforeEach(() => {
  request.mockReset();
});

async function chooseRowAction(row: string, action: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${row}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

it('deduplicates concurrent detection, serves cached results, and refreshes without discarding the last result on failure', async () => {
  let resolve!: (value: RabbitmqDetectionResult) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const first = renderHook(() => useDetection(101));
  const second = renderHook(() => useDetection(101));
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => resolve(detected));
  expect(first.result.current.result).toEqual(detected);
  expect(second.result.current.loading).toBe(false);
  const third = renderHook(() => useDetection(101));
  expect(third.result.current.result).toEqual(detected);
  expect(request).toHaveBeenCalledTimes(1);
  request.mockRejectedValueOnce(new Error('Probe unavailable'));
  act(() => first.result.current.refresh());
  await waitFor(() => expect(first.result.current.error).toBe('Probe unavailable'));
  expect(first.result.current.result).toEqual(detected);
  expect(request).toHaveBeenLastCalledWith('/api/rabbitmq/detection/101', { query: { refresh: 'true' } });
});

it('runs a refresh asked for while a detection is in flight once that one ends', async () => {
  let resolveFirst!: (value: RabbitmqDetectionResult) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolveFirst = done;
      }),
  );
  const hook = renderHook(() => useDetection(150));
  expect(request).toHaveBeenCalledTimes(1);
  // E.g. a new management port was saved while the first probe still ran.
  act(() => hook.result.current.refresh());
  act(() => hook.result.current.refresh());
  expect(request).toHaveBeenCalledTimes(1);

  const reprobed = { ...detected, mqttServerId: 150, managementApi: 'https://broker.test:25671' };
  request.mockResolvedValueOnce(reprobed);
  await act(async () => resolveFirst({ ...detected, mqttServerId: 150 }));
  await waitFor(() => expect(hook.result.current.result).toEqual(reprobed));
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith('/api/rabbitmq/detection/150', { query: { refresh: 'true' } });
  expect(hook.result.current.loading).toBe(false);
});

it('shows broker versions and refreshes into a meaningful authentication failure', async () => {
  const probes = [
    detected,
    { ...detected, authOk: false, managementVersion: null, error: 'Invalid management credentials' },
  ];
  request.mockImplementation(async (path: string) =>
    path.includes('/settings/')
      ? { mqttServerId: 102, managementPort: null, defaultManagementPort: 15671 }
      : probes.shift(),
  );
  render(<RabbitmqStatusPanel mqttServerId={102} />);
  expect(await screen.findByText('4.1.1')).toBeTruthy();
  expect(screen.getByText('OK')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh RabbitMQ status' }));
  expect(await screen.findByText('Invalid management credentials')).toBeTruthy();
  expect(screen.getByText('Failed')).toBeTruthy();
});

it('hides broker-specific controls for an undetected broker', async () => {
  request.mockResolvedValue({ ...detected, isRabbitMQ: false });
  const { container } = render(
    <>
      <RabbitmqStatusPanel mqttServerId={103} />
      <RabbitmqUserPanel mqttServerId={103} />
    </>,
  );
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve();
  });
  expect(container.textContent).toBe('');
});

it('validates creation then saves trimmed names, parsed tags and default MQTT permissions', async () => {
  request.mockResolvedValue(undefined);
  const onSaved = vi.fn(),
    onClose = vi.fn();
  render(
    <RabbitmqUserFormModal
      mqttServerId={7}
      isOpen
      user={null}
      vhosts={['factory']}
      onSaved={onSaved}
      onClose={onClose}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
  expect(await screen.findByText('Username is required.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: ' sensor ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
  expect(await screen.findByText('Password is required when creating a user.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fixture-password' } });
  fireEvent.change(screen.getByLabelText(/Tags/), { target: { value: ' management, monitoring, ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledWith('/api/rabbitmq/users/7/sensor', {
    method: 'PUT',
    body: {
      password: 'fixture-password',
      tags: ['management', 'monitoring'],
      permissions: [{ vhost: 'factory', ...DEFAULT_MQTT_PERMISSIONS }],
    },
  });
  expect(onClose).toHaveBeenCalledOnce();
});

it('refuses to create a user over an existing name instead of overwriting it', async () => {
  request.mockResolvedValue(undefined);
  render(
    <RabbitmqUserFormModal
      mqttServerId={7}
      isOpen
      user={null}
      vhosts={['/']}
      existingUsernames={['admin']}
      onSaved={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fixture-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
  expect(await screen.findByText('A user with this name already exists. Edit it instead.')).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

it('keeps existing passwords when editing and preserves the form after failed saves', async () => {
  request.mockRejectedValueOnce(new Error('Management unavailable')).mockResolvedValueOnce(undefined);
  const onSaved = vi.fn(),
    onClose = vi.fn();
  render(
    <RabbitmqUserFormModal mqttServerId={7} isOpen user={user} vhosts={['/']} onSaved={onSaved} onClose={onClose} />,
  );
  expect((screen.getByLabelText('Username') as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Management unavailable')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(request).toHaveBeenLastCalledWith('/api/rabbitmq/users/7/sensor', {
    method: 'PUT',
    body: { tags: ['management'] },
  });
});

it('saves edited permissions, rejects duplicate vhosts and removes persisted permissions', async () => {
  request.mockResolvedValue(undefined);
  const onSaved = vi.fn();
  render(
    <RabbitmqPermissionsModal
      mqttServerId={7}
      isOpen
      user={user}
      vhosts={['/', 'factory']}
      onSaved={onSaved}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Read'), { target: { value: '^factory$' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenLastCalledWith('/api/rabbitmq/users/7/sensor/permissions', {
    method: 'PUT',
    body: { vhost: '/', ...DEFAULT_MQTT_PERMISSIONS, read: '^factory$' },
  });
  fireEvent.change(screen.getByLabelText(/Add vhost/), { target: { value: '/' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.getByText('Permissions for vhost "/" are already listed.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove permissions on /' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(request).toHaveBeenLastCalledWith('/api/rabbitmq/users/7/sensor/permissions', {
    method: 'DELETE',
    query: { vhost: '/' },
  });
  expect(screen.getByText(/This user has no permissions/)).toBeTruthy();
});

it('loads users and requires confirmation before deletion, then refreshes the list', async () => {
  request.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path.includes('/detection/')) return detected;
    if (options?.method === 'DELETE') return undefined;
    return { mqttServerId: 104, users: [user], vhosts: ['/'] };
  });
  render(<RabbitmqUserPanel mqttServerId={104} canManage />);
  expect(await screen.findByRole('row', { name: /sensor/ })).toBeTruthy();
  await chooseRowAction('sensor', 'Delete user');
  const dialog = await screen.findByRole('alertdialog');
  expect(request.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/rabbitmq/users/104/sensor', { method: 'DELETE' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(request.mock.calls.filter(([path]) => path === '/api/rabbitmq/users/104')).toHaveLength(2);
});

it('keeps the delete dialog open on failure and names a generic failure only once', async () => {
  request.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path.includes('/detection/')) return detected;
    if (options?.method === 'DELETE') throw 'unreadable';
    return { mqttServerId: 107, users: [user], vhosts: ['/'] };
  });
  render(<RabbitmqUserPanel mqttServerId={107} canManage />);
  await chooseRowAction('sensor', 'Delete user');
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(await within(dialog).findAllByText('Deleting the user failed.')).toHaveLength(1);

  request.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (options?.method === 'DELETE') throw new Error('Broker refused');
    return { mqttServerId: 107, users: [user], vhosts: ['/'] };
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(await within(dialog).findByText('Broker refused')).toBeTruthy();
  expect(within(dialog).getByText('Deleting the user failed.')).toBeTruthy();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await chooseRowAction('sensor', 'Delete user');
  const reopened = await screen.findByRole('alertdialog');
  expect(within(reopened).queryByText('Broker refused')).toBeNull();
  expect(within(reopened).queryByText('Deleting the user failed.')).toBeNull();
});

it('shows user-list failures and permits an explicit retry', async () => {
  request.mockImplementation(async (path: string) => {
    if (path.includes('/detection/')) return detected;
    throw new Error('List unavailable');
  });
  render(<RabbitmqUserPanel mqttServerId={105} />);
  expect(await screen.findByText('List unavailable')).toBeTruthy();
  request.mockResolvedValue({ mqttServerId: 105, users: [], vhosts: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Reload RabbitMQ users' }));
  await waitFor(() => expect(screen.queryByText('List unavailable')).toBeNull());
  expect(await screen.findByRole('grid', { name: 'RabbitMQ users' })).toBeTruthy();
});

it('refreshes cached row translations without reloading users or changing their names', async () => {
  request.mockImplementation(async (path: string) => {
    if (path.includes('/detection/')) return detected;
    return { mqttServerId: 106, users: [{ ...user, tags: [] }], vhosts: ['/'] };
  });
  render(<RabbitmqUserPanel mqttServerId={106} canManage />);
  await screen.findByRole('button', { name: 'Actions for sensor' });
  const calls = request.mock.calls.length;
  act(() => useTranslationState.setState({ language: 'de' }));
  expect(screen.getByRole('button', { name: 'Aktionen für sensor' })).toBeTruthy();
  expect(screen.getByText('keine')).toBeTruthy();
  expect(screen.getByText('sensor')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(calls);
});

it('keeps the other edits in the permissions modal when one row is saved or removed, and reopens with the broker state', async () => {
  const broker = new Map(
    ['/', 'factory', 'old'].map((vhost) => [vhost, { vhost, configure: '.*', write: '.*', read: '.*' }]),
  );
  request.mockImplementation(async (path: string, options?: { method?: string; body?: never; query?: never }) => {
    if (path.includes('/detection/')) return detected;
    if (options?.method === 'PUT') {
      const permission = options.body as unknown as { vhost: string; configure: string; write: string; read: string };
      broker.set(permission.vhost, permission);
      return undefined;
    }
    if (options?.method === 'DELETE') {
      broker.delete((options.query as unknown as { vhost: string }).vhost);
      return undefined;
    }
    const users = [{ name: 'sensor', tags: [], permissions: [...broker.values()] }];
    return { mqttServerId: 108, users, vhosts: ['/', 'factory', 'old', 'lab'] };
  });
  const listLoads = () => request.mock.calls.filter(([path]) => path === '/api/rabbitmq/users/108').length;
  const read = (vhost: string) =>
    document.querySelector(`[data-cy="rabbitmq-permissions-read-input-${vhost}"]`) as HTMLInputElement;
  const press = (button: string) =>
    fireEvent.click(document.querySelector(`[data-cy="rabbitmq-permissions-${button}"]`) as HTMLElement);

  render(<RabbitmqUserPanel mqttServerId={108} canManage />);
  await chooseRowAction('sensor', 'Edit permissions');
  fireEvent.change(await screen.findByLabelText(/Add vhost/), { target: { value: 'lab' } });
  press('add-vhost-button');
  fireEvent.change(screen.getByLabelText(/Add vhost/), { target: { value: 'half-typ' } });
  fireEvent.change(read('/'), { target: { value: '^mine$' } });
  fireEvent.change(read('factory'), { target: { value: '^factory$' } });
  fireEvent.change(read('lab'), { target: { value: '^lab$' } });

  press('save-button-factory');
  await waitFor(() => expect(listLoads()).toBe(2));
  press('remove-button-old');
  await waitFor(() => expect(listLoads()).toBe(3));
  await waitFor(() => expect(read('old')).toBeNull());

  expect(broker.get('factory')?.read).toBe('^factory$');
  expect(read('/').value).toBe('^mine$');
  expect(read('factory').value).toBe('^factory$');
  expect(read('lab').value).toBe('^lab$');
  expect((screen.getByLabelText(/Add vhost/) as HTMLInputElement).value).toBe('half-typ');

  press('close-button');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await chooseRowAction('sensor', 'Edit permissions');
  await screen.findByRole('dialog');
  expect(read('/').value).toBe('.*');
  expect(read('factory').value).toBe('^factory$');
  expect(read('old')).toBeNull();
  expect(read('lab')).toBeNull();
});

it.each([
  { edited: false, shown: '^late$' },
  { edited: true, shown: '^newer$' },
])('shows a save that is answered after the modal was opened again (edited since: $edited)', async (scenario) => {
  const stored = ['/', 'factory'].map((vhost) => ({ vhost, configure: '.*', write: '.*', read: '.*' }));
  let answer: () => void = () => undefined;
  request.mockImplementation(async (path: string, options?: { method?: string; body?: never }) => {
    if (path.includes('/detection/')) return detected;
    if (options?.method === 'PUT') {
      await new Promise<void>((resolve) => (answer = resolve));
      stored[0] = options.body as unknown as (typeof stored)[number];
      return undefined;
    }
    return { mqttServerId: 109, users: [{ name: 'sensor', tags: [], permissions: [...stored] }], vhosts: ['/'] };
  });
  const reads = () =>
    [...document.querySelectorAll<HTMLInputElement>('[data-cy^="rabbitmq-permissions-read-input-"]')].map(
      (input) => input.value,
    );
  const cy = (name: string) => document.querySelector(`[data-cy="rabbitmq-permissions-${name}"]`) as HTMLElement;

  render(<RabbitmqUserPanel mqttServerId={109} canManage />);
  await chooseRowAction('sensor', 'Edit permissions');
  await screen.findByRole('dialog');
  fireEvent.change(cy('read-input-/'), { target: { value: '^late$' } });
  fireEvent.click(cy('save-button-/'));
  fireEvent.click(cy('close-button'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await chooseRowAction('sensor', 'Edit permissions');
  await screen.findByRole('dialog');
  expect(reads()).toEqual(['.*', '.*']);
  if (scenario.edited) fireEvent.change(cy('read-input-/'), { target: { value: '^newer$' } });

  await act(async () => answer());
  await waitFor(() => expect(reads()).toEqual([scenario.shown, '.*']));
});

describe('permissions modal with a slow broker', () => {
  type Permission = { vhost: string; configure: string; write: string; read: string };
  const cy = (name: string) => document.querySelector(`[data-cy="rabbitmq-permissions-${name}"]`) as HTMLElement;
  const read = (vhost = '/') => cy(`read-input-${vhost}`) as HTMLInputElement | null;
  const type = (value: string, vhost = '/') => fireEvent.change(read(vhost) as HTMLInputElement, { target: { value } });
  const settle = () => act(async () => undefined);
  let broker: Map<string, Permission>;
  let changes: string[];
  /** While set, changes wait for `answer` (with an error to refuse them). */
  let slow: boolean;
  let answer: (error?: Error) => void;

  beforeEach(() => {
    broker = new Map([['/', { vhost: '/', configure: '.*', write: '.*', read: 'p0' }]]);
    changes = [];
    slow = false;
    request.mockImplementation(
      async (path: string, options?: { method?: string; body?: Permission; query?: { vhost: string } }) => {
        if (path.includes('/detection/')) return detected;
        if (options?.method) {
          changes.push(`${options.method} ${options.body?.vhost ?? options.query?.vhost}`);
          if (slow)
            await new Promise<void>((resolve, reject) => {
              answer = (error) => (error ? reject(error) : resolve());
            });
          if (options.body) broker.set(options.body.vhost, options.body);
          else broker.delete(options.query?.vhost ?? '');
          return undefined;
        }
        const users = [{ name: 'sensor', tags: [], permissions: [...broker.values()] }];
        return { mqttServerId: 110, users, vhosts: ['/'] };
      },
    );
  });
  const open = async () => {
    await chooseRowAction('sensor', 'Edit permissions');
    await screen.findByRole('dialog');
  };
  const reopen = async () => {
    fireEvent.click(cy('close-button'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await open();
  };
  /** One save that is done, then a change of the same row that is answered only after the modal was opened again. */
  const changeTwiceAndReopen = async (second: () => void) => {
    render(<RabbitmqUserPanel mqttServerId={110} canManage />);
    await open();
    type('p1');
    fireEvent.click(cy('save-button-/'));
    await waitFor(() => expect(broker.get('/')?.read).toBe('p1'));
    await settle();
    slow = true;
    second();
    await reopen();
    expect(read()?.value).toBe('p1');
  };

  it('shows a second save of a row that is answered late', async () => {
    await changeTwiceAndReopen(() => {
      type('p2');
      fireEvent.click(cy('save-button-/'));
    });
    await act(async () => answer());
    expect(read()?.value).toBe('p2');
  });

  it('drops a saved row whose removal is answered late', async () => {
    await changeTwiceAndReopen(() => fireEvent.click(cy('remove-button-/')));
    await act(async () => answer());
    expect(read()).toBeNull();
  });

  it('shows a save that fails after the modal was opened again', async () => {
    await changeTwiceAndReopen(() => {
      type('p2');
      fireEvent.click(cy('save-button-/'));
    });
    await act(async () => answer(new Error('Broker refused')));
    expect(screen.getByText('Broker refused')).toBeTruthy();
    expect(read()?.value).toBe('p1');
  });

  it('keeps what is typed in a row while it is saved, and removes a new vhost from the broker once it is saved', async () => {
    render(<RabbitmqUserPanel mqttServerId={110} canManage />);
    await open();
    fireEvent.change(screen.getByLabelText(/Add vhost/), { target: { value: 'lab' } });
    fireEvent.click(cy('add-vhost-button'));
    slow = true;
    fireEvent.click(cy('save-button-lab'));
    type('newer', 'lab');
    await act(async () => answer());
    expect(read('lab')?.value).toBe('newer');
    slow = false;
    fireEvent.click(cy('remove-button-lab'));
    await waitFor(() => expect(changes).toEqual(['PUT lab', 'DELETE lab']));
  });

  it('ignores a list that was read before a newer one', async () => {
    render(<RabbitmqUserPanel mqttServerId={110} canManage />);
    await screen.findByText('sensor');
    const lists: ((name: string) => void)[] = [];
    request.mockImplementation(
      () =>
        new Promise((resolve) =>
          lists.push((name) =>
            resolve({ mqttServerId: 110, users: [{ name, tags: [], permissions: [] }], vhosts: [] }),
          ),
        ),
    );
    await open();
    request.mockImplementationOnce(async () => undefined);
    fireEvent.click(cy('save-button-/'));
    await waitFor(() => expect(lists).toHaveLength(1));
    request.mockImplementationOnce(async () => undefined);
    fireEvent.click(cy('save-button-/'));
    await waitFor(() => expect(lists).toHaveLength(2));
    await act(async () => lists[1]('new list'));
    await act(async () => lists[0]('old list'));
    expect(screen.getByText('new list')).toBeTruthy();
    expect(screen.queryByText('old list')).toBeNull();
  });

  it('fills the rows again for another user, not for a new object of the same one', () => {
    const props = { mqttServerId: 110, isOpen: true, vhosts: [], onClose: vi.fn(), onSaved: vi.fn() };
    const permissions = [...broker.values()];
    const view = render(<RabbitmqPermissionsModal {...props} user={{ name: 'sensor', tags: [], permissions }} />);
    type('typed');
    view.rerender(<RabbitmqPermissionsModal {...props} user={{ name: 'sensor', tags: ['management'], permissions }} />);
    expect(read()?.value).toBe('typed');
    view.rerender(<RabbitmqPermissionsModal {...props} user={{ name: 'other', tags: [], permissions }} />);
    expect(read()?.value).toBe('p0');
  });
});
