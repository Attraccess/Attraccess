import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SetupFailure, SetupFailureCode, SetupView } from '../../../shared/setup';
import { FailureScreen } from './FailureScreen';
import { FindStep } from './FindStep';
import { SetupFollow } from './SetupFollow';
import { SetupWizard } from './SetupWizard';
import texts from './setup.en.json';

const state = vi.hoisted(() => ({
  discovery: {} as Record<string, unknown>,
  setup: {} as Record<string, unknown>,
  retry: {} as Record<string, unknown>,
  refetch: vi.fn(),
  check: vi.fn(),
  start: vi.fn(),
}));
vi.mock('../api/queries', () => ({
  useDiscoveryQuery: () => ({ ...state.discovery, refetch: state.refetch }),
  useSetupsQuery: () => ({ data: [] }),
  useMqttServersQuery: () => ({ data: [{ id: 4 }] }),
  useSetupQuery: () => state.setup,
  useRetrySetupMutation: () => ({ mutate: vi.fn(), ...state.retry }),
  useStopSetupMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock('../api/client', () => ({ checkController: state.check, startSetup: state.start, blinkController: vi.fn() }));

const failure = (code: SetupFailureCode): SetupFailure => ({
  code,
  step: 'check',
  exitCode: 3,
  at: '2026-01-01T10:00:00.000Z',
});
const view = (over: Partial<SetupView>): SetupView => ({
  id: 9,
  name: 'Hall',
  address: '192.168.1.20',
  state: 'running',
  step: 'install',
  stepStartedAt: new Date().toISOString(),
  createdAt: '2026-01-01T10:00:00.000Z',
  controllerId: null,
  model: '751-9301',
  firmware: '31',
  erased: true,
  stopping: false,
  leftovers: false,
  failure: null,
  ...over,
});
const show = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const none = () => undefined;

beforeEach(() => {
  state.discovery = { data: { controllers: [], rangeUnknown: false }, isFetching: false };
  state.setup = {};
  state.retry = {};
  vi.clearAllMocks();
});
afterEach(cleanup);

describe('a setup failure', () => {
  const screenFor = (code: SetupFailureCode, erased = false) => {
    const actions = { onRetry: vi.fn(), onBack: vi.fn(), onPassword: vi.fn() };
    show(<FailureScreen failure={failure(code)} address="192.168.1.20" erased={erased} {...actions} />);
    return actions;
  };

  it('offers the one way forward that can help', () => {
    screenFor('password-refused');
    press(texts.failure.password);
    cleanup();
    const unsupported = screenFor('unsupported-model');
    press(texts.failure.back);
    expect(unsupported.onBack).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: texts.failure.retry })).toBeNull();
    cleanup();
    screenFor('mqtt-unreachable');
    expect(button(texts.failure.mqttSettings)).toBeTruthy();
    cleanup();
    screenFor('mqtt-not-chosen');
    expect(button(texts.failure.wagoSettings)).toBeTruthy();
    cleanup();
    const changed = screenFor('mqtt-unreachable', true);
    press(texts.failure.retry);
    expect(changed.onRetry).toHaveBeenCalled();
    expect(button(texts.failure.mqttSettings)).toBeTruthy();
  });

  it('keeps the way to another login, also after the controller was changed', () => {
    const rights = screenFor('login-rights');
    press(texts.failure.password);
    expect(rights.onPassword).toHaveBeenCalled();
    cleanup();
    const refused = screenFor('password-refused', true);
    press(texts.failure.password);
    expect(refused.onPassword).toHaveBeenCalled();
    press(texts.failure.retry);
    expect(refused.onRetry).toHaveBeenCalled();
  });

  it('copies the technical facts from the folded details', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    screenFor('step-failed');
    press(texts.failure.details);
    press(texts.failure.copy);
    await waitFor(() => expect(button(texts.failure.copied)).toBeTruthy());
    expect(writeText.mock.calls[0][0]).toContain('192.168.1.20');
    expect(writeText.mock.calls[0][0]).toContain('step-failed');
  });
});

describe('finding a controller', () => {
  it('can search again after a search that did not work', () => {
    state.discovery = { isFetching: false, isError: true };
    show(<FindStep onSelect={none} onOpen={none} onCancel={none} />);
    press(texts.none.again);
    expect(state.refetch).toHaveBeenCalled();
  });

  it('keeps the range field and refuses a range that is not private', () => {
    state.discovery = { data: { controllers: [], rangeUnknown: true }, isFetching: false };
    show(<FindStep onSelect={none} onOpen={none} onCancel={none} />);
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: '8.8.8.0/24' } });
    fireEvent.blur(field);
    expect(screen.getByText(texts.find.rangeError)).toBeTruthy();
    expect(button(texts.find.search)).toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: '10.1.2.0/24' } });
    // The server no longer calls the range unknown once one is entered.
    state.discovery = { data: { controllers: [], rangeUnknown: false }, isFetching: false };
    press(texts.find.search);
    expect(screen.getByDisplayValue('10.1.2.0/24')).toBeTruthy();
  });

  it('searches again or takes a typed address when nothing was found', () => {
    const onSelect = vi.fn();
    show(<FindStep onSelect={onSelect} onOpen={none} onCancel={none} />);
    press(texts.none.again);
    expect(state.refetch).toHaveBeenCalled();
    press(texts.none.enterAddress);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '192.168.1.30' } });
    press(texts.find.continue);
    expect(onSelect).toHaveBeenCalledWith('192.168.1.30');
  });

  it('shows what was found and asks for a range when none could be worked out', () => {
    state.discovery = {
      data: {
        controllers: [
          { address: '192.168.1.20', model: null, registeredAs: null },
          { address: '192.168.1.21', model: '751-9301', registeredAs: 'Door' },
        ],
        rangeUnknown: true,
      },
      isFetching: true,
      isError: true,
    };
    const onSelect = vi.fn();
    show(<FindStep onSelect={onSelect} onOpen={none} onCancel={none} />);
    fireEvent.click(screen.getByText(/192\.168\.1\.20/));
    press(texts.find.continue);
    expect(onSelect).toHaveBeenCalledWith('192.168.1.20');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '10.0.0.0/24' } });
    press(texts.find.search);
    press(texts.find.notListed);
  });
});

describe('the wizard', () => {
  it('asks for the password only after the factory login is refused, then confirms and starts', async () => {
    state.check
      .mockResolvedValueOnce({ ok: false, failure: failure('password-refused') })
      .mockResolvedValueOnce({ ok: true, model: '751-9301', firmware: '31' });
    state.start.mockResolvedValue({ ok: true, setup: view({}) });
    const onStarted = vi.fn();
    show(<SetupWizard passwordFor={null} onStarted={onStarted} onOpen={none} onCancel={none} />);
    press(texts.none.enterAddress);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '192.168.1.30' } });
    press(texts.find.continue);

    const password = await screen.findByLabelText(new RegExp(`^${texts.password.password}`), {
      selector: 'input',
    });
    fireEvent.change(password, { target: { value: 'pw' } });
    press(texts.password.continue);
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Hall' } });
    press(texts.confirm.start);

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(9));
    expect(state.start).toHaveBeenCalledWith(expect.objectContaining({ name: 'Hall', mqttServerId: 4 }));
  });

  it('starts one setup however often the form is submitted', async () => {
    state.check.mockResolvedValue({ ok: true, model: '751-9301', firmware: '31' });
    state.start.mockReturnValue(new Promise(() => undefined));
    show(<SetupWizard passwordFor={null} onStarted={none} onOpen={none} onCancel={none} />);
    press(texts.none.enterAddress);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '192.168.1.30' } });
    press(texts.find.continue);
    const name = await screen.findByRole('textbox');
    fireEvent.change(name, { target: { value: 'Hall' } });
    const form = name.closest('form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(state.start).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed user name after a refused password', async () => {
    state.check.mockResolvedValue({ ok: false, failure: failure('password-refused') });
    show(<SetupWizard passwordFor="192.168.1.30" onStarted={none} onOpen={none} onCancel={none} />);
    const username = () => screen.getByRole('textbox', { name: new RegExp(`^${texts.password.username}`) });
    fireEvent.change(username(), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText(new RegExp(`^${texts.password.password}`), { selector: 'input' }), {
      target: { value: 'pw' },
    });
    press(texts.password.continue);
    expect(await screen.findByText(texts.password.wrong)).toBeTruthy();
    expect(username()).toHaveProperty('value', 'operator');
  });

  it('shows a failure when the check cannot be reached', async () => {
    state.check.mockRejectedValue(new Error('offline'));
    show(<SetupWizard passwordFor="192.168.1.30" onStarted={none} onOpen={none} onCancel={none} />);
    fireEvent.change(screen.getByLabelText(new RegExp(`^${texts.password.password}`), { selector: 'input' }), {
      target: { value: 'pw' },
    });
    press(texts.password.continue);
    expect(await screen.findByRole('alert')).toBeTruthy();
    press(texts.failure.back);
    expect(button(texts.none.again)).toBeTruthy();
  });
});

describe('following a stored setup', () => {
  const follow = (setup: Record<string, unknown>) => {
    state.setup = setup;
    const onRestart = vi.fn();
    show(<SetupFollow id={9} onAdded={none} onRestart={onRestart} />);
    return onRestart;
  };

  it('shows each state of the setup', () => {
    follow({ data: view({}) });
    expect(screen.getByRole('progressbar')).toBeTruthy();
    cleanup();
    follow({ data: view({ state: 'stopped' }) });
    press(texts.stopped.again);
    cleanup();
    follow({ data: view({ state: 'failed' }) });
    expect(screen.getByRole('alert')).toBeTruthy();
    cleanup();
    state.retry = { data: { ok: false, failure: failure('controller-busy') } };
    follow({ data: view({ state: 'failed', failure: failure('transfer-failed') }) });
    expect(screen.getByText(texts.failure.codes['controller-busy'].title)).toBeTruthy();
  });

  it('offers to start over when the setup no longer exists', () => {
    const onRestart = follow({ isError: true });
    press(texts.notFound.again);
    expect(onRestart).toHaveBeenCalled();
    cleanup();
    follow({ isError: false });
    expect(screen.queryByRole('button', { name: texts.notFound.again })).toBeNull();
  });
});
