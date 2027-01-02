import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CsvInvite } from './index';
const state = vi.hoisted(() => ({
  file: undefined as File | undefined,
  invite: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  pending: false,
  options: {} as { onSuccess: () => void; onError: (error: unknown) => void },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({
      t: (key: string, values?: { fields: string }) => (values ? `${key}: ${values.fields}` : key),
    }),
  }))()),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useListRoles: () => ({ data: [{ key: 'member' }] }),
  useFindManyKey: 'users',
  useInviteUsersFromCsv: (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.invite, isPending: state.pending };
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.file = undefined;
  state.pending = false;
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    if (this.type === 'file') fireEvent.change(this, { target: { files: state.file ? [state.file] : [] } });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
async function map(label: string, option: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(label + '$') }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
}
it('requires a file and field mapping before submitting', () => {
  render(<CsvInvite />);
  fireEvent.click(screen.getByRole('button', { name: 'actions.invite' }));
  expect(state.invite).not.toHaveBeenCalled();
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'errors.missingConfig.title' }));
  fireEvent.click(screen.getByRole('button', { name: 'inputs.file' }));
  expect(state.invite).not.toHaveBeenCalled();
});
it('parses a real CSV preview, maps identity and role columns, skips distinct rejected rows, and refreshes users', async () => {
  state.file = new File(
    ['\uFEFFemail,user,role\r\nada@example.test,Ada,member\r\nben@example.test,Ben,member\r\n'],
    'people.csv',
    { type: 'text/csv' },
  );
  const done = vi.fn();
  const failed = vi.fn();
  render(<CsvInvite onSuccess={done} onError={failed} />);
  fireEvent.click(screen.getByRole('button', { name: 'inputs.file' }));
  await screen.findByRole('button', { name: /inputs.fieldMapping.roleKeyColumn$/ });
  await map('inputs.fieldMapping.email', 'email');
  await map('inputs.fieldMapping.username', 'user');
  await map('inputs.fieldMapping.roleKeyColumn', 'role');
  expect(await screen.findByText('ada@example.test')).toBeTruthy();
  expect(screen.getByText('Ada')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.invite' }));
  expect(state.invite).toHaveBeenLastCalledWith({
    body: {
      file: state.file,
      config: { emailKey: 'email', usernameKey: 'user', roleKeyColumn: 'role', ignoredRows: [] },
    },
  });
  const error = {
    body: {
      errors: [
        { row: 2, field: 'email', message: 'Invalid address', value: 'ada@example.test' },
        { row: 2, field: 'username', message: 'Duplicate username' },
        { row: 3, message: 'Rejected row' },
      ],
    },
  };
  act(() => state.options.onError(error));
  expect(failed).toHaveBeenCalledWith(error);
  expect(screen.getByText('Invalid address')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.inviteIgnore' }));
  expect(state.invite).toHaveBeenLastCalledWith({
    body: {
      file: state.file,
      config: { emailKey: 'email', usernameKey: 'user', roleKeyColumn: 'role', ignoredRows: [2, 3] },
    },
  });
  act(() => state.options.onSuccess());
  expect(done).toHaveBeenCalledOnce();
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['users'] });
  expect(screen.queryByText('Invalid address')).toBeNull();
});
it('clears preview data for malformed CSV and propagates errors without row details', async () => {
  state.file = new File(['email,user\n"unterminated'], 'invalid.csv', { type: 'text/csv' });
  const failed = vi.fn();
  render(<CsvInvite onError={failed} />);
  fireEvent.click(screen.getByRole('button', { name: 'inputs.file' }));
  await screen.findByRole('button', { name: 'invalid.csv' });
  await waitFor(() => expect(screen.queryByRole('button', { name: /inputs.fieldMapping.roleKeyColumn$/ })).toBeNull());
  const error = new Error('Network unavailable');
  act(() => state.options.onError(error));
  expect(failed).toHaveBeenCalledWith(error);
  expect(screen.queryByText('errors.title')).toBeNull();
});

it('maps optional first and last name columns, shows them in the preview and sends their keys', async () => {
  state.file = new File(['email,user,first,last\r\nada@example.test,ada,Ada,Lovelace\r\n'], 'people.csv', {
    type: 'text/csv',
  });
  render(<CsvInvite />);
  fireEvent.click(screen.getByRole('button', { name: 'inputs.file' }));
  await screen.findByRole('button', { name: /inputs.fieldMapping.firstName$/ });
  await map('inputs.fieldMapping.email', 'email');
  await map('inputs.fieldMapping.username', 'user');
  await map('inputs.fieldMapping.firstName', 'first');
  await map('inputs.fieldMapping.lastName', 'last');
  expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.invite' }));
  expect(state.invite).toHaveBeenLastCalledWith({
    body: {
      file: state.file,
      config: { emailKey: 'email', usernameKey: 'user', firstNameKey: 'first', lastNameKey: 'last', ignoredRows: [] },
    },
  });
});

const csv = (content: string, name = 'people.csv') => new File([content], name, { type: 'text/csv' });
const pick = (button: string) => fireEvent.click(screen.getByRole('button', { name: button }));
const invite = () => pick('actions.invite');
const sentConfig = () => state.invite.mock.lastCall?.[0].body.config;
const refuse = (...rows: number[]) =>
  act(() => state.options.onError({ body: { errors: rows.map((row) => ({ row, message: 'Rejected row' })) } }));
const SKIP = 'actions.inviteIgnore';

async function pickAndMap(content = 'email,username\r\nada@example.test,Ada\r\n') {
  state.file = csv(content);
  render(<CsvInvite />);
  pick('inputs.file');
  // The further columns are offered once the headers are read.
  await screen.findByRole('button', { name: /inputs.fieldMapping.firstName$/ });
  await map('inputs.fieldMapping.email', 'email');
  await map('inputs.fieldMapping.username', 'username');
}

it('offers and sends headers without the spaces around them, as the server reads them', async () => {
  await pickAndMap('email, username, role\r\nada@example.test, Ada, member\r\n');
  await map('inputs.fieldMapping.roleKeyColumn', 'role');
  invite();
  expect(sentConfig()).toEqual({
    emailKey: 'email',
    usernameKey: 'username',
    roleKeyColumn: 'role',
    ignoredRows: [],
  });
});

it.each(['other.csv', 'people.csv'])('forgets the skipped rows when %s is picked next', async (name) => {
  await pickAndMap();
  invite();
  refuse(2);
  pick(SKIP);
  expect(sentConfig().ignoredRows).toEqual([2]);
  refuse(3);

  state.file = csv('email,username\r\nben@example.test,Ben\r\n', name);
  pick('people.csv');
  expect(screen.queryByRole('grid', { name: 'csv-invite-errors' })).toBeNull();
  expect(screen.queryByRole('button', { name: SKIP })).toBeNull();
  invite();
  expect(sentConfig()).toEqual({ emailKey: 'email', usernameKey: 'username', ignoredRows: [] });
});

it('does not offer to skip a problem with the whole file, and never sends row 0', async () => {
  await pickAndMap();
  invite();
  refuse(0, 2);
  expect(screen.getByRole('grid', { name: 'csv-invite-errors' })).toBeTruthy();
  expect(screen.getByRole('rowheader', { name: 'errors.wholeFile' })).toBeTruthy();
  expect(screen.getByRole('rowheader', { name: '#2' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: SKIP })).toBeNull();
  invite();
  expect(sentConfig().ignoredRows).toEqual([]);
});

it('keeps adding skipped rows for the same file and mapping, and drops them when the mapping changes', async () => {
  await pickAndMap('email,username,nick\r\nada@example.test,Ada,ada\r\n');
  invite();
  refuse(2);
  pick(SKIP);
  refuse(3);
  pick(SKIP);
  expect(sentConfig().ignoredRows).toEqual([2, 3]);
  refuse(4);

  await map('inputs.fieldMapping.username', 'nick');
  expect(screen.queryByRole('grid', { name: 'csv-invite-errors' })).toBeNull();
  invite();
  expect(sentConfig()).toEqual({ emailKey: 'email', usernameKey: 'nick', ignoredRows: [] });
});

it('keeps the file and the mapping while an invite runs, whose refusal belongs to them', async () => {
  await pickAndMap();
  state.pending = true;
  invite();
  // The next render shows the running request.
  refuse(2);
  expect(screen.getByRole('button', { name: 'people.csv' })).toHaveProperty('disabled', true);
  const mapped = screen.getAllByRole('button', { name: /inputs\.fieldMapping\./ });
  expect(mapped).toHaveLength(5);
  for (const select of mapped) expect(select).toHaveProperty('disabled', true);
});

it.each(['email,email ,username', 'email,username, ', 'email,username,'])(
  'offers each header once and no empty one for "%s"',
  async (headers) => {
    await pickAndMap(`${headers}\r\nada@example.test,Ada,x\r\n`);
    fireEvent.click(screen.getByRole('button', { name: /inputs.fieldMapping.firstName$/ }));
    await screen.findByRole('option', { name: '—' });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['—', 'email', 'username']);
  },
);

const warning = () => screen.queryByRole('alert')?.textContent;
const ALL_COLUMNS = {
  emailKey: 'email',
  usernameKey: 'username',
  firstNameKey: 'first',
  lastNameKey: 'last',
  roleKeyColumn: 'role',
  ignoredRows: [],
};

async function pickAllMapped() {
  await pickAndMap('email,username,first,last,role\r\nada@example.test,Ada,Ada,Lovelace,member\r\n');
  await map('inputs.fieldMapping.firstName', 'first');
  await map('inputs.fieldMapping.lastName', 'last');
  await map('inputs.fieldMapping.roleKeyColumn', 'role');
}

async function pickNext(content: string, name = 'next.csv', previous = 'people.csv', email = 'ben@example.test') {
  state.file = csv(content, name);
  pick(previous);
  // The preview shows the new file once its headers are read.
  await screen.findByText(email);
}

it.each(['next.csv', 'people.csv'])(
  'keeps only the choices whose column is also in %s and names the others until they are chosen again',
  async (name) => {
    await pickAllMapped();
    await pickNext('email,username,first,group\r\nben@example.test,Ben,Ben,member\r\n', name);

    // No toast reports the cleared choices, so the warning has to announce itself.
    expect(warning()).toBe('missingColumns: errors.fields.lastName, errors.fields.roleColumn');
    invite();
    expect(sentConfig()).toEqual({
      emailKey: 'email',
      usernameKey: 'username',
      firstNameKey: 'first',
      ignoredRows: [],
    });

    await map('inputs.fieldMapping.lastName', 'group');
    expect(warning()).toBe('missingColumns: errors.fields.roleColumn');
    await map('inputs.fieldMapping.roleKeyColumn', 'group');
    expect(warning()).toBeUndefined();
  },
);

it('asks for a cleared email column instead of sending it', async () => {
  await pickAndMap();
  state.file = csv('mail,username\r\nben@example.test,Ben\r\n', 'next.csv');
  pick('people.csv');
  await waitFor(() => expect(warning()).toBe('missingColumns: inputs.fieldMapping.email'));
  invite();
  expect(state.invite).not.toHaveBeenCalled();
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'errors.missingConfig.title' }));
});

it('shows no warning when every chosen column is in the next file', async () => {
  await pickAllMapped();
  await pickNext('role,last,first,username,email\r\nmember,Byron,Ben,Ben,ben@example.test\r\n');
  expect(warning()).toBeUndefined();
  invite();
  expect(sentConfig()).toEqual(ALL_COLUMNS);
});

it.each([
  ['malformed', 'email,user\n"unterminated'],
  ['empty', ''],
  ['blank-headed', '\r\nben@example.test,Ben\r\n'],
])('keeps the choices when the next file is %s', async (_case, content) => {
  await pickAllMapped();
  state.file = csv(content, 'broken.csv');
  pick('people.csv');
  await waitFor(() => expect(screen.queryByText('ada@example.test')).toBeNull());
  expect(warning()).toBeUndefined();
  invite();
  expect(sentConfig()).toEqual(ALL_COLUMNS);
});

it('takes up a choice again when the corrected file has its column, so that nobody loses the role', async () => {
  await pickAllMapped();
  await pickNext('email,username,first,last,rolle\r\nben@example.test,Ben,Ben,Byron,member\r\n');
  expect(warning()).toBe('missingColumns: errors.fields.roleColumn');

  // A file that cannot be read in between says nothing about the columns.
  state.file = csv('email,user\n"unterminated', 'broken.csv');
  pick('next.csv');
  expect(warning()).toBeUndefined();
  await waitFor(() => expect(screen.queryByText('ben@example.test')).toBeNull());
  expect(warning()).toBeUndefined();

  state.file = csv('email,username,first,last,role\r\ncy@example.test,Cy,Cy,Young,member\r\n', 'fixed.csv');
  pick('broken.csv');
  await screen.findByText('cy@example.test');
  expect(warning()).toBeUndefined();
  invite();
  expect(sentConfig()).toEqual(ALL_COLUMNS);
});

it('names a missing column again for every further file that lacks it', async () => {
  await pickAllMapped();
  await pickNext('email,username,first,last\r\nben@example.test,Ben,Ben,Byron\r\n');
  state.file = csv('email,username,first,last\r\ncy@example.test,Cy,Cy,Young\r\n', 'third.csv');
  pick('next.csv');
  await screen.findByText('cy@example.test');
  expect(warning()).toBe('missingColumns: errors.fields.roleColumn');
});

it('judges the choices by the picked file only, never by the one before it', async () => {
  await pickAllMapped();
  const slow = csv('email,username\r\nben@example.test,Ben\r\n', 'slow.csv');
  const content = await slow.text();
  let finishReading: () => void = vi.fn();
  slow.text = () => new Promise<string>((resolve) => (finishReading = () => resolve(content)));
  state.file = slow;
  pick('people.csv');
  // Not read yet: all choices are sent, and the server refuses the missing column.
  invite();
  expect(sentConfig()).toEqual(ALL_COLUMNS);

  await pickNext(
    'email,username,first,last\r\ncy@example.test,Cy,Cy,Young\r\n',
    'next.csv',
    'slow.csv',
    'cy@example.test',
  );
  await act(async () => finishReading());
  expect(warning()).toBe('missingColumns: errors.fields.roleColumn');
  invite();
  expect(sentConfig()).toEqual({ ...ALL_COLUMNS, roleKeyColumn: undefined });
});

it('forgets a missing column once the administrator chooses none', async () => {
  await pickAllMapped();
  await pickNext('email,username,first,last\r\nben@example.test,Ben,Ben,Byron\r\n');
  await map('inputs.fieldMapping.roleKeyColumn', '—');
  expect(warning()).toBeUndefined();

  state.file = csv('email,username,first,last,role\r\ncy@example.test,Cy,Cy,Young,member\r\n', 'third.csv');
  pick('next.csv');
  await screen.findByText('cy@example.test');
  invite();
  expect(sentConfig()).not.toHaveProperty('roleKeyColumn');
});
