/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  READER_UI_SCREEN_TIMING,
  READER_UI_SLOTS,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
} from '@attraccess/plugins-backend-sdk';
import { validateReaderUiCapabilities } from '../../../../resources/forms/reader-ui.validation';
import { CardSessionService } from './card-session.service';
import { UiScreenService } from './ui-screen.service';
import { isUiMessageSuperseded, UiSlotService } from './ui-slot.service';
import { lastSent, makeSocket, sentTypes } from './ui-test-helpers.test-fixture';

const SLOT = READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS;
const CAPABILITIES = {
  schemaVersion: 1,
  components: ['col', 'row', 'text', 'badge', 'icon', 'button', 'progress', 'countdown', 'spacer'],
  slots: Object.values(READER_UI_SLOTS),
  steps: [],
  maxPayloadBytes: 3072,
  maxNodes: 32,
  maxDepth: 5,
  maxLiveNodes: 64,
  display: { w: 480, h: 480, touch: true },
  input: { touch: true, buttons: 0, cardHold: true },
  feedback: { leds: false, beeper: true },
  charset: 'latin1',
  images: false,
  screens: { version: 1 },
};

const screen = (key: string, extra: Record<string, unknown> = {}): ReaderUiActionResult => ({
  screen: {
    key,
    title: 'Reserve',
    body: {
      t: 'col',
      c: [
        { t: 'button', id: 'duration', text: '1 h', value: 60 },
        { t: 'button', id: 'duration', text: '2 h', value: 120, disabled: true },
      ],
    },
    ...extra,
  } as never,
});

async function setup(
  options: { answer?: (ctx: ReaderUiActionContext) => any; capabilities?: unknown; refreshScreen?: jest.Mock } = {},
) {
  const onAction = jest.fn(async (ctx: ReaderUiActionContext) => (options.answer ?? (() => screen('first')))(ctx));
  const provider = {
    onAction,
    ...(options.refreshScreen && { refreshScreen: options.refreshScreen }),
    getSlotContributions: jest.fn(async () => [
      {
        slotId: SLOT,
        key: 'reserve',
        tree: { t: 'col', c: [{ t: 'button', id: 'reserve', text: 'Reserve', variant: 'auto' }] },
      },
    ]),
  };
  const plugins = new Map<string, any>([['reservations', provider]]);
  const registry = {
    providers: () => [...plugins].map(([plugin, p]) => ({ plugin, provider: p })),
    provider: (name: string) => plugins.get(name),
  };
  const toggles = { readerEnabled: true, disabled: new Set<string>() };
  const alerts = { suspended: false, isReaderSuspended: () => alerts.suspended, onCleared: jest.fn() };
  const reader = { id: 5, resources: [{ id: 12 }] };
  const cardSessions = new CardSessionService();
  const socket = makeSocket();
  const slots = new UiSlotService(
    registry as never,
    { widgetToggles: jest.fn(async () => toggles) } as never,
    alerts as never,
    { findReaderById: jest.fn(async () => reader) } as never,
    { sockets: new Map([[socket.id, socket]]) } as never,
    cardSessions,
    { getDefaultLanguage: async () => 'en' } as never,
    { activeResourceIds: async () => new Set() } as never,
  );
  const user = { isDisabled: false };
  const users = { findOne: jest.fn(async () => user) };
  const screens = new UiScreenService(registry as never, slots, cardSessions, users as never);
  await slots.onFirmwareInfo(socket, 'capabilities' in options ? options.capabilities : CAPABILITIES);
  let session = cardSessions.issue(socket, 7, 'de');
  await slots.sync(socket);
  await settle();

  let seq = 0;
  const slotOf = (extra = {}) => ({
    resourceId: 12,
    slot: SLOT,
    owner: 'reservations',
    key: 'reserve',
    revision: 1,
    ...extra,
  });
  const tap = (payload: Record<string, unknown>) =>
    screens.handleAction(socket, { cardSessionId: session.id, seq: ++seq, ...payload });
  return {
    socket,
    onAction,
    plugins,
    toggles,
    alerts,
    user,
    reader,
    cardSessions,
    slots,
    screens,
    tap,
    slotOf,
    signIn: (userId: number) => {
      socket.state.verifiedUserId = userId;
      session = cardSessions.issue(socket, userId, 'en');
      return session;
    },
    session: () => session,
    reserve: () => tap({ actionId: 'reserve', slot: slotOf() }),
    onScreen: (actionId: string, extra: Record<string, unknown> = {}) => {
      const open = lastSent(socket, 'UI_SCREEN_OPEN');
      return tap({ actionId, screenId: open.screenId, revision: open.revision, ...extra });
    },
    opened: () => lastSent(socket, 'UI_SCREEN_OPEN'),
    closed: () => lastSent(socket, 'UI_SCREEN_CLOSE'),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('UiScreenService', () => {
  beforeEach(() => jest.spyOn(require('@nestjs/common').Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('shows buttons to a signed-in user only, and opens the screen the plugin answers a tap with', async () => {
    const t = await setup();
    expect(lastSent(t.socket, 'UI_SLOT_UPDATE')).toMatchObject({ slot: SLOT, key: 'reserve' });
    await t.reserve();
    expect(t.onAction).toHaveBeenCalledWith(
      expect.objectContaining({ readerId: 5, resourceId: 12, userId: 7, language: 'de', actionId: 'reserve' }),
    );
    expect(t.onAction.mock.calls[0][0].screen).toBeUndefined();
    expect(t.opened()).toMatchObject({
      screenId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      revision: 1,
      owner: 'reservations',
      resourceId: 12,
      cardSessionId: t.session().id,
      back: 'close',
      title: 'Reserve',
    });

    t.cardSessions.end(t.socket, t.session().id, 'reader');
    await t.slots.sync(t.socket);
    await settle();
    expect(lastSent(t.socket, 'UI_SLOT_UPDATE')).toMatchObject({ slot: SLOT, tree: null });
  });

  it.each([
    ['older firmware', { ...CAPABILITIES, screens: undefined }],
    ['a reader without a touch display', { ...CAPABILITIES, input: { ...CAPABILITIES.input, touch: false } }],
    ['an invalid announcement', { ...CAPABILITIES, screens: { version: 'x' } }],
  ])('never sends buttons or screens to %s', async (_name, capabilities) => {
    const t = await setup({ capabilities });
    await t.reserve();
    expect(t.onAction).not.toHaveBeenCalled();
    expect(sentTypes(t.socket)).toEqual([]);
  });

  it('replaces the content in place and hands the plugin back its state, which the reader never sees', async () => {
    const t = await setup({
      answer: (ctx) => screen('next', { state: { taps: ((ctx.screen?.state as any)?.taps ?? 0) + 1 }, back: 'action' }),
    });
    await t.reserve();
    const { screenId } = t.opened();
    await t.onScreen('duration', { value: 60 });
    expect(t.onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ actionId: 'duration', value: 60, screen: { key: 'next', state: { taps: 1 } } }),
    );
    expect(t.opened()).toMatchObject({ screenId, revision: 2 });
    await t.onScreen('_back');
    expect(t.onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ actionId: '_back', screen: { key: 'next', state: { taps: 2 } } }),
    );
    expect(JSON.stringify(t.socket.sendMessage.mock.calls)).not.toContain('taps');
  });

  it('does nothing more for a user who was disabled while signed in', async () => {
    const t = await setup();
    await t.reserve();
    const { screenId } = t.opened();
    t.user.isDisabled = true;
    await t.onScreen('duration', { value: 60 });
    expect(t.onAction).toHaveBeenCalledTimes(1);
    expect(t.closed()).toEqual({ screenId, reason: 'expired' });
  });

  it('closes with a notice when the plugin is done', async () => {
    const answers: any[] = [screen('first'), { close: true, notice: { text: 'Saved → ok', tone: 'success' } }];
    const t = await setup({ answer: () => answers.shift() });
    await t.reserve();
    const { screenId } = t.opened();
    await t.onScreen('duration', { value: 60 });
    expect(t.closed()).toEqual({
      screenId,
      reason: 'done',
      notice: { text: expect.stringMatching(/^Saved .* ok$/), tone: 'success' },
    });
    // The screen is gone: taps on it do nothing but close it once more.
    await t.onScreen('duration', { value: 60 });
    expect(t.onAction).toHaveBeenCalledTimes(2);
    expect(t.closed()).toEqual({ screenId, reason: 'expired' });
  });

  it('refuses taps that were not on offer', async () => {
    const t = await setup();
    await t.reserve();
    for (const [actionId, extra] of [
      ['duration', { value: 120 }], // disabled
      ['duration', { value: 90 }],
      ['duration', {}],
      ['cancel', {}],
      ['_back', {}], // this screen closes on the reader
      ['duration', { value: 60, revision: 0 }],
      ['duration', { value: 60, revision: '1' }],
      [5, {}],
    ] as any[]) {
      await t.onScreen(actionId, extra);
    }
    await t.tap({ actionId: 'reserve', slot: t.slotOf({ resourceId: 13 }) });
    await t.tap({ actionId: 'reserve', slot: t.slotOf({ owner: 'other' }) });
    await t.tap({ actionId: 'other', slot: t.slotOf() });
    await t.tap({ actionId: 'reserve', slot: t.slotOf({ slot: READER_UI_SLOTS.RESOURCE_DETAILS_BODY }) });
    await t.tap({ actionId: 'reserve', slot: null });
    expect(t.onAction).toHaveBeenCalledTimes(1);
  });

  it('accepts only days and minutes a calendar or timeline shows', async () => {
    const t = await setup({
      answer: () =>
        screen('time', {
          body: {
            t: 'col',
            c: [
              {
                t: 'calendar',
                id: 'day',
                lead: 0,
                days: 'm-s'.padEnd(30, '-'),
                weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
                legend: { mostly: 'a', some: 'b', today: 'c', unavailable: 'Maintenance' },
              },
              { t: 'timeline', id: 'start', spanMinutes: 600, cells: 'ffrr', ticks: [], legend: [] },
            ],
          },
        }),
    });
    await t.reserve();
    for (const value of [0, 2, 31, -1, 1.5]) await t.onScreen('day', { value });
    for (const value of [-1, 601]) await t.onScreen('start', { value });
    expect(t.onAction).toHaveBeenCalledTimes(1);
    await t.onScreen('day', { value: 3 });
    await t.onScreen('start', { value: 600 });
    expect(t.onAction).toHaveBeenCalledTimes(3);
  });

  it('handles every tap once, also when it arrives twice or late', async () => {
    const t = await setup();
    const first = { cardSessionId: t.session().id, seq: 10, actionId: 'reserve', slot: t.slotOf() };
    await Promise.all([
      t.screens.handleAction(t.socket, first),
      t.screens.handleAction(t.socket, { ...first, seq: 11 }),
    ]);
    await t.screens.handleAction(t.socket, first);
    await t.screens.handleAction(t.socket, { ...first, seq: 9 });
    await t.screens.handleAction(t.socket, { ...first, seq: undefined });
    expect(t.onAction).toHaveBeenCalledTimes(1);
  });

  it('ignores a flood', async () => {
    const t = await setup();
    for (let i = 0; i < READER_UI_SCREEN_TIMING.maxActionsPerWindow + 5; i += 1) await t.reserve();
    expect(t.onAction).toHaveBeenCalledTimes(READER_UI_SCREEN_TIMING.maxActionsPerWindow);
  });

  it('refuses a tap under another card session, and closes the screen of the previous user', async () => {
    const t = await setup();
    await t.reserve();
    const { screenId, revision } = t.opened();
    const old = t.session().id;
    t.signIn(8);
    expect(t.closed()).toEqual({ screenId, reason: 'expired' });
    await t.tap({ cardSessionId: old, actionId: 'duration', value: 60, screenId, revision });
    await t.tap({ actionId: 'duration', value: 60, screenId, revision }); // the new user on the old screen
    expect(t.onAction).toHaveBeenCalledTimes(1);
  });

  it('keeps the screen when the sign-in ran out on the server only, and drops it when the reader signed out', async () => {
    const t = await setup();
    await t.reserve();
    t.cardSessions.end(t.socket, t.session().id, 'expired');
    await t.onScreen('duration', { value: 60 });
    expect(t.opened().revision).toBe(2);
    const { screenId } = t.opened();
    t.cardSessions.end(t.socket, t.session().id, 'reader');
    await t.onScreen('duration', { value: 60 });
    expect(t.onAction).toHaveBeenCalledTimes(2);
    expect(t.closed()).toEqual({ screenId, reason: 'expired' });
  });

  it('drops an answer that comes after the reader closed the screen', async () => {
    const releases: (() => void)[] = [];
    const t = await setup({
      answer: (ctx) =>
        ctx.screen ? new Promise((resolve) => releases.push(() => resolve(screen('late')))) : screen('first'),
    });
    await t.reserve();
    const { screenId } = t.opened();
    const pending = t.onScreen('duration', { value: 60 });
    await settle();
    t.screens.handleDismissed(t.socket, { screenId, reason: 'back' });
    releases.forEach((release) => release());
    await pending;
    expect(t.opened().revision).toBe(1);
    await t.reserve();
    expect(t.opened().screenId).not.toBe(screenId);
  });

  it('says so when the plugin fails or answers with something broken, and leaves no screen behind', async () => {
    const answers: any[] = [
      () => screen('first'),
      () => {
        throw new Error('boom');
      },
      () => screen('first', { title: 'x'.repeat(50) }),
      () => screen('first', { body: { t: 'col', c: [{ t: 'button', id: '_back', text: 'x' }] } }),
      () => screen('first', { state: 'x'.repeat(5000) }),
      () => ({ close: true, notice: { text: 5 } }),
    ];
    const t = await setup({ answer: () => answers.shift()() });
    await t.reserve();
    const { screenId } = t.opened();
    await t.onScreen('duration', { value: 60 });
    expect(t.closed()).toEqual({ screenId, reason: 'error' });
    while (answers.length > 0) {
      t.socket.sendMessage.mockClear();
      await t.reserve();
      expect(sentTypes(t.socket)).toEqual(['UI_SCREEN_CLOSE']);
      expect(t.closed()).toEqual({ screenId: null, reason: 'error' });
    }
    // Five failures in a row: the host stops calling the plugin for a while.
    const calls = t.onAction.mock.calls.length;
    await t.reserve();
    expect(t.onAction).toHaveBeenCalledTimes(calls);
    expect(t.closed()).toEqual({ screenId: null, reason: 'error' });
  });

  it.each<[string, (t: Awaited<ReturnType<typeof setup>>) => void]>([
    ['the plugin is gone', (t) => t.plugins.clear()],
    ['its widgets are switched off', (t) => t.toggles.disabled.add('12|reservations')],
    ['the reader shows no plugin content', (t) => (t.toggles.readerEnabled = false)],
    ['the reader is suspended after crashes', (t) => (t.alerts.suspended = true)],
    ['the resource left the reader', (t) => (t.socket.state.uiSlots.resourceIds = [])],
  ])('closes the screen when %s', async (_name, change) => {
    const t = await setup();
    await t.reserve();
    change(t);
    await t.onScreen('duration', { value: 60 });
    expect(t.onAction).toHaveBeenCalledTimes(1);
    expect(t.closed()).toMatchObject({ reason: 'plugin-off' });
  });

  it('closes an idle screen with the next sync after the plugin was switched off', async () => {
    const t = await setup();
    await t.reserve();
    t.toggles.disabled.add('12|reservations');
    await t.slots.sync(t.socket);
    await settle();
    expect(t.closed()).toEqual({ screenId: t.opened().screenId, reason: 'plugin-off' });
  });

  it('drops pending retries once something newer was sent', async () => {
    const t = await setup();
    const message = (type: string, at: number) =>
      t.socket.sendMessage.mock.calls.map(([m]: any[]) => m).filter((m: any) => m.data.type === type)[at];
    await t.reserve();
    const first = message('UI_SCREEN_OPEN', 0);
    expect(isUiMessageSuperseded(t.socket, first)).toBe(false);
    await t.onScreen('duration', { value: 60 });
    expect(isUiMessageSuperseded(t.socket, first)).toBe(true);
    t.signIn(8);
    expect(isUiMessageSuperseded(t.socket, message('UI_SCREEN_OPEN', 1))).toBe(true);
    const close = message('UI_SCREEN_CLOSE', 0);
    await t.slots.sync(t.socket);
    await t.reserve();
    expect(isUiMessageSuperseded(t.socket, close)).toBe(false);
  });

  it('keeps the realistic capabilities of a touch reader', () => {
    expect(validateReaderUiCapabilities(CAPABILITIES)?.screens).toEqual({ version: 1 });
    expect(validateReaderUiCapabilities({ ...CAPABILITIES, screens: { version: 9 } })?.screens).toEqual({ version: 2 });
  });

  describe('a screen that refreshes itself', () => {
    const TABS = [{ id: 'tab-heat', text: 'Heat', symbol: 'heat' }];
    const withTabs = { ...CAPABILITIES, screens: { version: 2 } };
    const page = (text: string, id = 'cool', extra: Record<string, unknown> = {}) =>
      screen('heat', { tabs: TABS, body: { t: 'canvas', shapes: [{ box: [0, 0, 50, 50], text, id }] }, ...extra });
    const pageOnly = (...args: Parameters<typeof page>) => (page(...args) as { screen: unknown }).screen;
    const tick = () => jest.advanceTimersByTimeAsync(READER_UI_SCREEN_TIMING.refreshMs);

    beforeEach(() => jest.useFakeTimers({ doNotFake: ['setImmediate'] }));
    afterEach(() => jest.useRealTimers());

    async function openPage(refreshScreen: jest.Mock, capabilities: unknown = withTabs) {
      const t = await setup({ answer: () => page('20 °C'), capabilities, refreshScreen });
      await t.reserve();
      return t;
    }
    const count = (t: Awaited<ReturnType<typeof setup>>) =>
      sentTypes(t.socket).filter((type) => type === 'UI_SCREEN_OPEN').length;

    it('sends a changed page only', async () => {
      const refreshScreen = jest.fn(async () => pageOnly('20 °C'));
      const t = await openPage(refreshScreen);
      await tick();
      expect(refreshScreen).toHaveBeenCalledWith(
        expect.objectContaining({ resourceId: 12, userId: 7, screen: { key: 'heat', state: null } }),
      );
      expect(count(t)).toBe(1);
      refreshScreen.mockResolvedValue(pageOnly('30 °C'));
      await tick();
      expect(count(t)).toBe(2);
      expect(t.opened()).toMatchObject({ revision: 2, body: { t: 'canvas', s: [{ x: '30 °C' }] } });
    });

    it('takes a tap made on the page before a refresh while it still offers the button', async () => {
      const t = await openPage(jest.fn(async () => pageOnly('30 °C')));
      const { screenId } = t.opened();
      await tick();
      t.onAction.mockClear();
      await t.tap({ actionId: 'cool', screenId, revision: 1 });
      expect(t.onAction).toHaveBeenCalledTimes(1);
      // Answered with revision 3: taps on anything older are for a page that is gone.
      await t.tap({ actionId: 'cool', screenId, revision: 2 });
      expect(t.onAction).toHaveBeenCalledTimes(1);
    });

    it('answers a tap on a button that went with the refresh by showing the page again', async () => {
      const t = await openPage(jest.fn(async () => pageOnly('30 °C', 'other')));
      const { screenId } = t.opened();
      await tick();
      t.onAction.mockClear();
      await t.tap({ actionId: 'cool', screenId, revision: 1 });
      expect(t.onAction).not.toHaveBeenCalled();
      expect(t.opened()).toMatchObject({ screenId, revision: 3 });
    });

    it('stops when the page closes, and keeps the page when the plugin fails', async () => {
      const refreshScreen = jest.fn().mockRejectedValueOnce(new Error('no printer')).mockResolvedValue(null);
      const t = await openPage(refreshScreen);
      await tick();
      await tick();
      expect(refreshScreen).toHaveBeenCalledTimes(2);
      expect(count(t)).toBe(1);
      t.screens.handleDismissed(t.socket, { screenId: t.opened().screenId, reason: 'back' });
      await tick();
      expect(refreshScreen).toHaveBeenCalledTimes(2);
    });

    it('asks for one page at a time, and drops it when the reader was tapped meanwhile', async () => {
      const releases: ((page: unknown) => void)[] = [];
      const refreshScreen = jest.fn(() => new Promise((resolve) => releases.push(resolve)));
      const t = await openPage(refreshScreen);
      await tick();
      await tick();
      expect(refreshScreen).toHaveBeenCalledTimes(1);
      await t.onScreen('cool');
      expect(t.opened().revision).toBe(2);
      releases[0](pageOnly('30 °C'));
      await settle();
      expect(count(t)).toBe(2);
      await tick();
      expect(refreshScreen).toHaveBeenCalledTimes(2);
    });

    it.each<[string, (t: Awaited<ReturnType<typeof setup>>) => void]>([
      ['the reader signed out', (t) => t.cardSessions.end(t.socket, t.session().id, 'reader')],
      ['the sign-in ran out', (t) => t.cardSessions.end(t.socket, t.session().id, 'expired')],
      ['somebody else signed in', (t) => t.signIn(8)],
    ])('shows nobody a page that was asked for before %s, and asks no more', async (_when, leave) => {
      const releases: ((page: unknown) => void)[] = [];
      const refreshScreen = jest.fn(() => new Promise((resolve) => releases.push(resolve)));
      const t = await openPage(refreshScreen);
      await tick();
      leave(t);
      releases[0](pageOnly('30 °C'));
      await settle();
      await tick();
      await tick();
      expect(count(t)).toBe(1);
      expect(refreshScreen).toHaveBeenCalledTimes(1);
    });

    it('leaves readers without tabs alone', async () => {
      const refreshScreen = jest.fn();
      const t = await setup({ refreshScreen });
      await t.reserve();
      await tick();
      expect(refreshScreen).not.toHaveBeenCalled();
      const plain = await openPage(refreshScreen, CAPABILITIES);
      expect(count(plain)).toBe(0);
      expect(plain.closed()).toBeDefined();
    });
  });
});
