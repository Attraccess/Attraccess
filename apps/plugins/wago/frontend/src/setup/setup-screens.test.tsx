import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETUP_FAILURE_CODES, type SetupFailure, type SetupFailureCode, type SetupView } from '../../../shared/setup';
import { wagoTranslations } from '../i18n';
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
  blink: vi.fn(),
  setups: [] as unknown[],
  stop: {} as Record<string, unknown>,
}));
vi.mock('../api/queries', () => ({
  useDiscoveryQuery: () => ({ ...state.discovery, refetch: state.refetch }),
  useSetupsQuery: () => ({ data: state.setups }),
  useMqttServersQuery: () => ({ data: [{ id: 4 }] }),
  useSetupQuery: () => state.setup,
  useRetrySetupMutation: () => ({ mutate: vi.fn(), ...state.retry }),
  useStopSetupMutation: () => ({ mutateAsync: vi.fn(), ...state.stop }),
}));
vi.mock('../api/client', () => ({
  checkController: state.check,
  startSetup: state.start,
  blinkController: state.blink,
}));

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
const stored = { address: '192.168.1.30', name: 'Hall', erased: true };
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
  state.stop = {};
  state.setups = [];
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

  it('explains every failure in both languages', () => {
    for (const language of ['en', 'de'] as const) {
      const codes: Record<string, unknown> = wagoTranslations[language].setup.failure.codes;
      expect(Object.keys(codes).sort()).toEqual([...SETUP_FAILURE_CODES].sort());
      for (const code of SETUP_FAILURE_CODES)
        expect(codes[code], `${language} ${code}`).toEqual({
          title: expect.stringMatching(/\S/),
          what: expect.stringMatching(/\S/),
          fix: expect.stringMatching(/\S/),
        });
    }
    for (const code of SETUP_FAILURE_CODES) {
      screenFor(code);
      for (const text of Object.values(texts.failure.codes[code])) expect(screen.getByText(text)).toBeTruthy();
      cleanup();
    }
  });

  it('leads back to the search when another controller answers, also after erasing the first one', () => {
    for (const erased of [false, true]) {
      const { onBack } = screenFor('controller-changed', erased);
      expect(screen.getByRole('heading', { name: texts.failure.codes['controller-changed'].title })).toBeTruthy();
      expect(screen.queryByText(texts.failure.leftovers)).toBeNull();
      expect(screen.queryByRole('button', { name: texts.failure.retry })).toBeNull();
      press(texts.failure.back);
      expect(onBack).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('offers to copy only where the browser has a clipboard, and survives a refusal', async () => {
    Object.assign(navigator, { clipboard: undefined });
    screenFor('step-failed');
    press(texts.failure.details);
    expect(screen.queryByRole('button', { name: texts.failure.copy })).toBeNull();
    cleanup();
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.assign(navigator, { clipboard: { writeText } });
    screenFor('step-failed');
    press(texts.failure.details);
    await act(async () => press(texts.failure.copy));
    expect(writeText).toHaveBeenCalled();
    expect(button(texts.failure.copy)).toBeTruthy();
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
    show(<FindStep takeFocus={false} onSelect={none} onOpen={none} onCancel={none} />);
    press(texts.none.again);
    expect(state.refetch).toHaveBeenCalled();
  });

  it('keeps the range field and refuses a range that is not private', () => {
    state.discovery = { data: { controllers: [], rangeUnknown: true }, isFetching: false };
    show(<FindStep takeFocus={false} onSelect={none} onOpen={none} onCancel={none} />);
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: '8.8.8.0/24' } });
    fireEvent.blur(field);
    expect(screen.getByText(texts.find.rangeError)).toBeTruthy();
    expect(button(texts.find.search)).toHaveProperty('disabled', true);
    for (const range of ['10.1.0.0/16', '10.1.0.0/21', '10.1.2.0/33']) {
      fireEvent.change(field, { target: { value: range } });
      expect(button(texts.find.search)).toHaveProperty('disabled', true);
    }
    fireEvent.change(field, { target: { value: '10.1.0.0/22' } });
    expect(button(texts.find.search)).toHaveProperty('disabled', false);
    fireEvent.change(field, { target: { value: '10.1.2.0/24' } });
    // The server no longer calls the range unknown once one is entered.
    state.discovery = { data: { controllers: [], rangeUnknown: false }, isFetching: false };
    press(texts.find.search);
    expect(screen.getByDisplayValue('10.1.2.0/24')).toBeTruthy();
  });

  it('searches again or takes a typed address when nothing was found', () => {
    const onSelect = vi.fn();
    show(<FindStep takeFocus={false} onSelect={onSelect} onOpen={none} onCancel={none} />);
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
          { address: '192.168.1.20', registeredAs: null },
          { address: '192.168.1.21', registeredAs: 'Door' },
        ],
        rangeUnknown: true,
      },
      isFetching: true,
      isError: true,
    };
    const onSelect = vi.fn();
    show(<FindStep takeFocus={false} onSelect={onSelect} onOpen={none} onCancel={none} />);
    fireEvent.click(screen.getByText(/192\.168\.1\.20/));
    press(texts.find.continue);
    expect(onSelect).toHaveBeenCalledWith('192.168.1.20');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '10.0.0.0/24' } });
    press(texts.find.search);
    press(texts.find.notListed);
  });
});

describe('the find screen', () => {
  const find = (over: Partial<Parameters<typeof FindStep>[0]> = {}) => (
    <MemoryRouter>
      <FindStep takeFocus={false} onSelect={none} onOpen={none} onCancel={none} {...over} />
    </MemoryRouter>
  );
  const found = (...registeredAs: (string | null)[]) => ({
    controllers: registeredAs.map((name, index) => ({ address: `192.168.1.2${index}`, registeredAs: name })),
    rangeUnknown: false,
  });

  it('shows a controller that is already set up, but does not let it be chosen', () => {
    state.discovery = { data: found('Door'), isFetching: false };
    render(find());
    const card = screen.getByRole('option');
    expect(card.textContent).toContain('Already set up: Door');
    expect(card.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(card);
    expect(button(texts.find.continue)).toHaveProperty('disabled', true);
  });

  it('opens an unfinished setup from the list', () => {
    state.setups = [view({ state: 'failed' })];
    const onOpen = vi.fn();
    render(find({ onOpen }));
    press('Open the setup of Hall');
    expect(onOpen).toHaveBeenCalledWith(9);
  });

  it('announces the search in one place, which keeps the focus when searching again', () => {
    state.discovery = { isFetching: true };
    const { rerender } = render(find());
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(texts.find.searching);
    expect(screen.getByText(new RegExp(texts.find.looking))).toBeTruthy();

    state.discovery = { data: found(null, null), isFetching: false };
    rerender(find());
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('2 controllers found');
    expect(screen.queryByText(new RegExp(texts.find.looking))).toBeNull();
    press(texts.none.again);
    expect(state.refetch).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(status);

    state.discovery = { data: found(), isFetching: false };
    rerender(find());
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe(texts.none.title);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: texts.none.title }));
  });

  it('takes the focus only when coming back from another screen', () => {
    state.discovery = { data: found(null), isFetching: false };
    render(find());
    expect(document.activeElement).toBe(document.body);
    cleanup();
    render(find({ takeFocus: true }));
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('accepts a typed address only from a private network, and can still search again', () => {
    render(find());
    press(texts.none.enterAddress);
    const field = screen.getByRole('textbox');
    for (const address of ['8.8.8.8', '192.168.01.4', '192.168.1']) {
      fireEvent.change(field, { target: { value: address } });
      expect(screen.getByText(texts.find.addressError)).toBeTruthy();
      expect(button(texts.find.continue)).toHaveProperty('disabled', true);
    }
    press(texts.none.again);
    expect(state.refetch).toHaveBeenCalled();
  });
});

describe('the wizard', () => {
  const enterPassword = async () => {
    fireEvent.change(await screen.findByLabelText(new RegExp(`^${texts.password.password}`), { selector: 'input' }), {
      target: { value: 'pw' },
    });
    press(texts.password.continue);
  };

  it('says while the light blinks that it does, and afterwards that it did', async () => {
    state.check.mockResolvedValue({ ok: true, model: '751-9301', firmware: '31' });
    let finish: (result: { blinked: boolean }) => void = none;
    state.blink.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show(<SetupWizard restart={{ stored }} onStarted={none} onOpen={none} onCancel={none} />);
    await enterPassword();
    fireEvent.click(await screen.findByRole('button', { name: texts.confirm.blink }));
    expect(screen.getByText(texts.confirm.blinkPending)).toBeTruthy();
    await act(async () => finish({ blinked: true }));
    expect(screen.getByText(texts.confirm.blinking)).toBeTruthy();
    expect(screen.queryByText(texts.confirm.blinkPending)).toBeNull();
  });

  it('keeps the name after a start that failed', async () => {
    state.check.mockResolvedValue({ ok: true, model: '751-9301', firmware: '31' });
    state.start.mockRejectedValue(new Error('offline'));
    show(<SetupWizard restart={null} onStarted={none} onOpen={none} onCancel={none} />);
    press(texts.none.enterAddress);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '192.168.1.30' } });
    press(texts.find.continue);
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Pool' } });
    press(texts.confirm.start);
    expect(await screen.findByText(texts.failure.unchanged)).toBeTruthy();
    press(texts.failure.retry);
    expect(await screen.findByDisplayValue('Pool')).toBeTruthy();
  });

  it('continues a stored setup with its name and with what was already erased', async () => {
    state.check
      .mockResolvedValueOnce({ ok: false, failure: failure('mqtt-unreachable') })
      .mockResolvedValueOnce({ ok: true, model: '751-9301', firmware: '31' });
    show(<SetupWizard restart={{ stored }} onStarted={none} onOpen={none} onCancel={none} />);
    await enterPassword();
    expect(await screen.findByRole('heading', { name: texts.failure.halted })).toBeTruthy();
    expect(screen.queryByText(texts.failure.unchanged)).toBeNull();
    press(texts.failure.retry);
    expect(await screen.findByDisplayValue('Hall')).toBeTruthy();
  });

  it('asks for the password only after the factory login is refused, then confirms and starts', async () => {
    state.check
      .mockResolvedValueOnce({ ok: false, failure: failure('password-refused') })
      .mockResolvedValueOnce({ ok: true, model: '751-9301', firmware: '31' });
    state.start.mockResolvedValue({ ok: true, setup: view({}) });
    const onStarted = vi.fn();
    show(<SetupWizard restart={null} onStarted={onStarted} onOpen={none} onCancel={none} />);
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
    show(<SetupWizard restart={null} onStarted={none} onOpen={none} onCancel={none} />);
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
    show(<SetupWizard restart={{ stored }} onStarted={none} onOpen={none} onCancel={none} />);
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
    show(<SetupWizard restart={{ stored }} onStarted={none} onOpen={none} onCancel={none} />);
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

  it('never moves the bar back', () => {
    const at = (step: SetupView['step']) => {
      state.setup = { data: view({ step }) };
      return (
        <MemoryRouter>
          <SetupFollow id={9} onAdded={none} onRestart={none} />
        </MemoryRouter>
      );
    };
    const value = () => Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'));
    const { rerender } = render(at('install'));
    const before = value();
    expect(before).toBeGreaterThan(0);
    rerender(at('check'));
    expect(value()).toBe(before);
    rerender(at('connect'));
    expect(value()).toBeGreaterThan(before);
  });

  it('says when a setup could not be loaded and loads it again', () => {
    const refetch = vi.fn();
    follow({ isError: true, error: new PluginApiError('down', 503), refetch });
    expect(screen.getByRole('alert').textContent).toBe(texts.loadFailed);
    press(texts.failure.retry);
    expect(refetch).toHaveBeenCalled();
    cleanup();
    // A refresh in the background that fails leaves the setup on screen.
    follow({ data: view({}), isError: true, error: new PluginApiError('down', 503) });
    expect(screen.getByRole('progressbar')).toBeTruthy();
  });

  it('says when trying again did not get through', () => {
    state.retry = { isError: true };
    follow({ data: view({ state: 'failed', failure: failure('transfer-failed') }) });
    expect(screen.getByText(texts.requestFailed)).toBeTruthy();
  });

  it('keeps the question open and says so when stopping did not get through', async () => {
    const mutateAsync = vi.fn().mockRejectedValue(new Error('offline'));
    state.stop = { mutateAsync, isError: true };
    follow({ data: view({}) });
    press(texts.running.stop);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('button', { name: texts.running.keep })).toBeTruthy();
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: texts.running.stop })));
    expect(mutateAsync).toHaveBeenCalled();
    expect(within(screen.getByRole('alertdialog')).getByText(texts.requestFailed)).toBeTruthy();
  });

  it('passes the stored setup on when its password is needed', () => {
    const setup = view({ state: 'failed', failure: failure('password-refused') });
    const onRestart = follow({ data: setup });
    press(texts.failure.password);
    expect(onRestart).toHaveBeenCalledWith(setup);
  });

  it('offers to start over when the setup no longer exists', () => {
    const onRestart = follow({ isError: true, error: new PluginApiError('gone', 404) });
    press(texts.notFound.again);
    expect(onRestart).toHaveBeenCalled();
    cleanup();
    follow({ isError: false });
    expect(screen.queryByRole('button', { name: texts.notFound.again })).toBeNull();
  });
});
