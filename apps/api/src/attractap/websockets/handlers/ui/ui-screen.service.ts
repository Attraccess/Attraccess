import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  READER_UI_BACK_ACTION,
  READER_UI_SCREEN_TIMING,
  supportsReaderScreens,
  supportsReaderTabs,
  type ReaderUiActionContext,
  type ReaderUiCapabilities,
  type ReaderUiScreenCloseReason,
} from '@attraccess/plugins-backend-sdk';
import { ReaderUiRegistry } from '../../../../plugin-system/reader-ui/reader-ui.registry';
import type { ValidatedScreen } from '../../../../resources/forms/reader-ui-screen.validation';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapEvent, AttractapEventType, type AuthenticatedWebSocket } from '../../websocket.types';
import { CardSessionService } from './card-session.service';
import { UiActionRunner, type UiActionOutcome, type UiNotice } from './ui-action-runner';
import { UiSlotService } from './ui-slot.service';
import type { CardSessionState, UiOpenScreen, UiScreenState } from './ui-socket-state';
import { allowsTap, frameTargets, tapTargets } from './ui-tap-targets';

const SCREEN_ID = /^[A-Za-z0-9_-]{22}$/;

/** A tap that passed every check that needs no database. */
interface Tap {
  plugin: string;
  resourceId: number;
  actionId: string;
  value?: number;
  /** The screen it was made on; unset for a button of the resource page. */
  screen?: UiOpenScreen;
}

type Refusal = 'stale' | 'unknown-screen' | 'not-offered';

/**
 * Plugin screens on readers (UI_SCREEN_OPEN, UI_SCREEN_CLOSE, UI_ACTION, UI_SCREEN_DISMISSED). The server decides what
 * a screen shows and checks every tap: the card is still signed in, the resource belongs to the reader, the button was
 * offered on the screen the tap was made on, and the tap was not handled before. Taps never authorize anything; the
 * plugin checks the rights of the signed-in user.
 */
@Injectable()
export class UiScreenService {
  private readonly logger = new Logger(UiScreenService.name);
  private readonly runner = new UiActionRunner((text) => this.logger.warn(text));

  constructor(
    private readonly registry: ReaderUiRegistry,
    private readonly slots: UiSlotService,
    private readonly cardSessions: CardSessionService,
    private readonly users: UsersService,
  ) {
    cardSessions.onStarted((socket, session) => this.abandon(socket, session.id));
    // Only the reader knows when its user is gone: a login that ran out on the server may come back with the next tap.
    cardSessions.onEnded((socket, _session, reason) => reason === 'reader' && this.abandon(socket, null));
    slots.onSynced((socket) => void this.closeUnavailable(socket));
  }

  async handleAction(socket: AuthenticatedWebSocket, payload: Record<string, unknown>): Promise<void> {
    const capabilities = socket.state?.uiSlots?.capabilities;
    if (socket.readerId == null || !capabilities || !supportsReaderScreens(capabilities)) return;
    const state = this.stateOf(socket);
    if (!this.accepts(state, payload)) return;

    if (!this.cardSessions.resume(socket, payload.cardSessionId, socket.state.verifiedUserId)) {
      this.close(socket, screenIdOf(payload), 'expired');
      return;
    }
    const session = this.cardSessions.current(socket) as CardSessionState;
    const tap = this.resolve(socket, state, session, payload);
    if (typeof tap === 'string') {
      this.logger.debug(`Ignored a tap on reader ${socket.readerId}: ${tap}`);
      // A stale revision needs no answer: the newer one is on its way. The reader waits for an answer otherwise.
      if (tap === 'unknown-screen') this.close(socket, screenIdOf(payload), 'expired');
      else if (tap === 'not-offered' && !payload.screenId) this.close(socket, null, 'done');
      // What was tapped went with a refreshed page the reader may have shown already.
      else if (tap === 'not-offered' && state.open) this.sendOpen(socket, state, nextRevision(state.open));
      return;
    }

    const turn = { session };
    state.turn = turn;
    try {
      await this.run(socket, state, tap, {
        readerId: socket.readerId,
        resourceId: tap.resourceId,
        userId: session.userId,
        capabilities,
        language: session.language,
        actionId: tap.actionId,
        value: tap.value,
        screen: tap.screen && { key: tap.screen.key, state: parseState(tap.screen.state) },
        now: new Date(),
      });
    } finally {
      if (state.turn === turn) state.turn = null;
    }
  }

  /** UI_SCREEN_DISMISSED: the reader closed the screen itself. An answer still on its way is dropped. */
  handleDismissed(socket: AuthenticatedWebSocket, payload: Record<string, unknown>): void {
    const state = socket.state?.uiScreen;
    if (!state?.open || state.open.screenId !== payload?.screenId) return;
    const { reason } = payload;
    this.logger.debug(`Reader ${socket.readerId} closed a plugin screen: ${String(reason).slice(0, 16)}`);
    if (reason === 'back') {
      this.cardSessions.resume(socket, state.open.cardSessionId, socket.state.verifiedUserId);
    }
    forget(state);
  }

  /** Order, duplicates and floods. Only a tap that passes uses up its number. */
  private accepts(state: UiScreenState, payload: Record<string, unknown>): boolean {
    const now = Date.now();
    const age = now - state.window.since;
    // A clock that was set back would otherwise keep the window open until it has caught up.
    if (age < 0 || age >= READER_UI_SCREEN_TIMING.actionWindowMs) state.window = { since: now, taps: 0 };
    state.window.taps += 1;
    if (state.window.taps > READER_UI_SCREEN_TIMING.maxActionsPerWindow) return false;
    const seq = payload?.seq;
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq <= state.lastSeq) return false;
    if (state.turn) return false;
    state.lastSeq = seq;
    return true;
  }

  private resolve(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    session: CardSessionState,
    payload: Record<string, unknown>,
  ): Tap | Refusal {
    const { actionId, value } = payload;
    if (typeof actionId !== 'string' || (value !== undefined && !Number.isSafeInteger(value))) return 'not-offered';
    const tapped = { actionId, ...(value === undefined ? {} : { value: value as number }) };
    if (payload.screenId !== undefined) {
      const { open } = state;
      if (!open || open.screenId !== payload.screenId || open.cardSessionId !== session.id) return 'unknown-screen';
      const { revision } = payload;
      if (typeof revision !== 'number' || revision < open.since || revision > open.revision) return 'stale';
      const offered =
        actionId === READER_UI_BACK_ACTION
          ? open.back === 'action' && value === undefined
          : allowsTap(open.targets, actionId, tapped.value);
      return offered ? { ...tapped, plugin: open.plugin, resourceId: open.resourceId, screen: open } : 'not-offered';
    }
    // Any revision will do: what counts is whether the button is on offer now.
    const record = this.slots.actionSlot(socket, payload.slot, session.id);
    if (!record || !allowsTap(record.targets ?? [], actionId, tapped.value)) return 'not-offered';
    return { ...tapped, plugin: record.plugin, resourceId: record.resourceId };
  }

  private async run(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    tap: Tap,
    context: ReaderUiActionContext,
  ): Promise<void> {
    const turn = state.turn;
    const [available, user] = await Promise.all([
      this.available(socket, tap.plugin, tap.resourceId),
      this.users.findOne({ id: context.userId }),
    ]);
    const provider = this.registry.provider(tap.plugin);
    if (state.turn !== turn) return;
    // The card session outlives the tap; a user disabled since then may do nothing more.
    if (!user || user.isDisabled) return this.finish(socket, state, tap, 'expired');
    if (!available || !provider?.onAction) return this.finish(socket, state, tap, 'plugin-off');

    const result = await this.runner.run(tap.plugin, provider.onAction.bind(provider), context);
    // Signed out, screen closed or socket gone meanwhile: what the plugin did stays, but nobody waits for the answer.
    if (state.turn !== turn) return;
    if (result.kind === 'failure') return this.finish(socket, state, tap, 'error');
    this.show(socket, state, tap, context, result.value);
  }

  private show(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    tap: Tap,
    context: ReaderUiActionContext,
    outcome: UiActionOutcome,
  ): void {
    if (!('screen' in outcome)) return this.finish(socket, state, tap, 'done', outcome.notice);
    const cardSessionId = this.cardSessions.current(socket)?.id;
    if (!cardSessionId) return;
    this.sendOpen(socket, state, opened(tap, outcome.screen, cardSessionId));
    this.scheduleRefresh(socket, state, context.capabilities);
  }

  private sendOpen(socket: AuthenticatedWebSocket, state: UiScreenState, open: UiOpenScreen): void {
    state.open = open;
    this.send(socket, state, AttractapEventType.UI_SCREEN_OPEN, {
      screenId: open.screenId,
      revision: open.revision,
      owner: open.plugin.slice(0, 64),
      resourceId: open.resourceId,
      cardSessionId: open.cardSessionId,
      serverNowMs: Date.now(),
      back: open.back,
      ...JSON.parse(open.content),
    });
  }

  /** Looks at the open screen again and again while it shows; each new screen starts over. */
  private scheduleRefresh(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    capabilities: ReaderUiCapabilities,
  ): void {
    if (state.refreshTimer) clearTimeout(state.refreshTimer);
    state.refreshTimer = null;
    if (!state.open || !supportsReaderTabs(capabilities)) return;
    if (!this.registry.provider(state.open.plugin)?.refreshScreen) return;
    state.refreshTimer = setTimeout(() => {
      void this.refresh(socket, state, capabilities).finally(() => {
        if (socket.state?.uiScreen === state) this.scheduleRefresh(socket, state, capabilities);
      });
    }, READER_UI_SCREEN_TIMING.refreshMs);
    state.refreshTimer.unref?.();
  }

  private async refresh(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    capabilities: ReaderUiCapabilities,
  ): Promise<void> {
    const { open } = state;
    const session = this.cardSessions.current(socket);
    const provider = open && this.registry.provider(open.plugin);
    // Nothing for a login that ran out, and no page in between while a tap is answered.
    if (!provider?.refreshScreen || state.turn || session?.id !== open.cardSessionId || socket.readerId == null) return;
    const next = await this.runner.refresh(open.plugin, provider.refreshScreen.bind(provider), {
      readerId: socket.readerId,
      resourceId: open.resourceId,
      userId: session.userId,
      capabilities,
      language: session.language,
      screen: { key: open.key, state: parseState(open.state) },
      now: new Date(),
    });
    const current = socket.state?.uiScreen === state && state.open === open && !state.turn;
    if (!next || !current || this.cardSessions.current(socket)?.id !== open.cardSessionId) return;
    const shown = { ...nextRevision(open), ...contentOf(next) };
    if (shown.content === open.content && shown.key === open.key && shown.back === open.back) {
      state.open = { ...open, state: shown.state };
      return;
    }
    this.sendOpen(socket, state, shown);
  }

  /** Answers a tap without a (next) screen. */
  private finish(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    tap: Tap,
    reason: ReaderUiScreenCloseReason,
    notice?: UiNotice,
  ): void {
    forget(state);
    this.close(socket, tap.screen?.screenId ?? null, reason, notice);
  }

  /** Another card, or none, is signed in: the screen and any pending answer belonged to the previous user. */
  private abandon(socket: AuthenticatedWebSocket, cardSessionId: string | null): void {
    const state = socket.state?.uiScreen;
    const owner = state?.open?.cardSessionId ?? state?.turn?.session.id;
    if (!state || !owner || owner === cardSessionId) return;
    const screenId = state.open?.screenId;
    forget(state);
    if (screenId) this.close(socket, screenId, 'expired');
  }

  /** Runs after every slot sync, so a plugin that was switched off or suspended does not keep its screen. */
  private async closeUnavailable(socket: AuthenticatedWebSocket): Promise<void> {
    const open = socket.state?.uiScreen?.open;
    if (!open || (await this.available(socket, open.plugin, open.resourceId))) return;
    const state = socket.state.uiScreen;
    if (state?.open?.screenId !== open.screenId) return;
    forget(state);
    this.close(socket, open.screenId, 'plugin-off');
  }

  private async available(socket: AuthenticatedWebSocket, plugin: string, resourceId: number): Promise<boolean> {
    if (!this.registry.provider(plugin)?.onAction) return false;
    return this.slots.mayShow(socket, plugin, resourceId).catch((error: Error) => {
      this.logger.warn(`Could not check plugin ${plugin} for reader ${socket.readerId}: ${error.message}`);
      return false;
    });
  }

  private close(
    socket: AuthenticatedWebSocket,
    screenId: string | null,
    reason: ReaderUiScreenCloseReason,
    notice?: UiNotice,
  ): void {
    this.send(socket, this.stateOf(socket), AttractapEventType.UI_SCREEN_CLOSE, {
      screenId,
      reason,
      ...(notice ? { notice } : {}),
    });
  }

  private send(
    socket: AuthenticatedWebSocket,
    state: UiScreenState,
    type: AttractapEventType,
    payload: Record<string, unknown>,
  ): void {
    state.latest = payload;
    void socket.sendMessage(new AttractapEvent(type, payload)).catch(() => undefined);
  }

  private stateOf(socket: AuthenticatedWebSocket): UiScreenState {
    socket.state.uiScreen ??= {
      open: null,
      turn: null,
      lastSeq: 0,
      window: { since: 0, taps: 0 },
      latest: null,
      refreshTimer: null,
    };
    return socket.state.uiScreen;
  }
}

/** No screen is open, and the answer of a running action is not wanted any more. */
function forget(state: UiScreenState): void {
  state.open = null;
  state.turn = null;
  if (state.refreshTimer) clearTimeout(state.refreshTimer);
  state.refreshTimer = null;
}

const contentOf = ({ key, back, state, content }: ValidatedScreen) => ({
  key,
  back,
  state: JSON.stringify(state ?? null),
  targets: [...tapTargets([content.body, ...(content.actions ?? [])]), ...frameTargets(content)],
  content: JSON.stringify(content),
});

/** The next revision of the open screen, or a new screen. */
function opened({ screen, plugin, resourceId }: Tap, next: ValidatedScreen, cardSessionId: string): UiOpenScreen {
  const revision = (screen?.revision ?? 0) + 1;
  return {
    screenId: screen?.screenId ?? randomBytes(16).toString('base64url'),
    revision,
    since: revision,
    plugin,
    resourceId,
    cardSessionId,
    ...contentOf(next),
  };
}

const nextRevision = (open: UiOpenScreen): UiOpenScreen => ({ ...open, revision: open.revision + 1 });

const parseState = (json: string): unknown => JSON.parse(json);

const screenIdOf = ({ screenId }: Record<string, unknown>) =>
  typeof screenId === 'string' && SCREEN_ID.test(screenId) ? screenId : null;
