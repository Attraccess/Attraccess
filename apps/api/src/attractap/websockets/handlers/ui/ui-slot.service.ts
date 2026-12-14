import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ReaderRouter } from '../../reader-router';
import { rethrowValkeyUnavailable } from '../../../../cluster/valkey-call';
import { OnEvent } from '@nestjs/event-emitter';
import { remoteEvent } from '../../reader-event-relay';
import { ResourceUsageAction } from '@attraccess/application-models';
import { READER_UI_SLOTS, READER_UI_TIMING, type ReaderUiCapabilities } from '@attraccess/plugins-backend-sdk';
import { AttractapService } from '../../../attractap.service';
import { ReaderUpdatedEvent } from '../../../events';
import { validateReaderUiCapabilities } from '../../../../resources/forms/reader-ui.validation';
import { ReaderUiAlertsService } from '../../../../plugin-system/reader-ui/reader-ui-alerts.service';
import { ReaderUiSettingsService } from '../../../../plugin-system/reader-ui/reader-ui-settings.service';
import {
  READER_UI_INVALIDATE_EVENT,
  ReaderUiRegistry,
  type ReaderUiInvalidation,
} from '../../../../plugin-system/reader-ui/reader-ui.registry';
import { SettingsService } from '../../../../settings/settings.service';
import {
  ResourceSessionStartedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../../../../resources/usage/events/resource-usage.events';
import { AttractapEvent, AttractapEventType, type AuthenticatedWebSocket } from '../../websocket.types';
import { WebsocketService } from '../../websocket.service';
import { ReaderActiveUsageService } from '../../reader-active-usage.service';
import { CardSessionService } from './card-session.service';
import { UiSlotRateLimiter } from './ui-rate-limiter';
import { isScreenMessageSuperseded } from './ui-screen-retries';
import { collectContributions, pendingKey, skipProvider, type Collected, type Desired } from './ui-slot-contributions';
import { contributionKey, type UiContributionRecord, type UiSlotsState } from './ui-socket-state';

const USAGE_CHANGED = 'ui-slot.usage-changed';
const SYNC = 'ui-slot.sync';
const CONTRIBUTIONS = 'ui-slot.contributions';
const CONTRIBUTIONS_TIMEOUT_MS = 5_000;

/** Plugin invalidations within this window become one sync per reader. */
export const UI_INVALIDATE_DEBOUNCE_MS = 100;
/** Hash of a record the reader cleared on its own: the next sync sends it again. */
const FORGOTTEN = 'forgotten';
const REPORT_STATUSES = ['skipped', 'dropped'];

/** Per pass of `syncOnce`. */
interface Pass {
  socket: AuthenticatedWebSocket;
  state: UiSlotsState;
  now: number;
  /** Sign-in/out: user-scoped content is replaced or removed without waiting for the rate limit. */
  privacy: boolean;
  blockedFor: number;
  /** Card session when the pass started; user-scoped records sent by this pass belong to it. */
  cardSessionId: string | undefined;
}

/** Pushes plugin slot contributions to a reader and keeps its view of them in step (UI_SLOT_UPDATE). */
@Injectable()
export class UiSlotService implements OnModuleInit {
  private readonly logger = new Logger(UiSlotService.name);
  /** Public slots use the reader language (D18); null until read or changed. */
  private defaultLanguage: 'en' | 'de' | null = null;
  private readonly synced: ((socket: AuthenticatedWebSocket) => void)[] = [];

  constructor(
    private readonly registry: ReaderUiRegistry,
    private readonly settings: ReaderUiSettingsService,
    private readonly alerts: ReaderUiAlertsService,
    private readonly attractapService: AttractapService,
    private readonly websocketService: WebsocketService,
    private readonly cardSessions: CardSessionService,
    private readonly settingsService: SettingsService,
    private readonly activeUsage: ReaderActiveUsageService,
    @Optional() private readonly router?: ReaderRouter,
  ) {
    cardSessions.onStarted((socket) => this.privacySync(socket));
    cardSessions.onEnded((socket) => this.readerSignedOut(socket));
    alerts.onCleared((alert) => {
      if (alert.kind === 'crash-loop') this.syncReader(alert.readerId ?? undefined);
    });
  }

  /** After READER_FIRMWARE_INFO: remember the reader's capabilities, reset revisions and do the full sync. */
  async onFirmwareInfo(socket: AuthenticatedWebSocket, rawUi: unknown): Promise<void> {
    this.cleanup(socket);
    socket.state.uiSlots = this.freshState(validateReaderUiCapabilities(rawUi));
    await this.sync(socket);
  }

  /** Runs after every sync: rights, switches or plugins may have changed. */
  onSynced(listener: (socket: AuthenticatedWebSocket) => void): void {
    this.synced.push(listener);
  }

  /** Whether a plugin may show anything for a resource on this reader right now. */
  async mayShow(socket: AuthenticatedWebSocket, plugin: string, resourceId: number): Promise<boolean> {
    const state = socket.state?.uiSlots;
    if (!state || socket.readerId == null || this.readerSkipReason(state.capabilities, socket.readerId)) return false;
    if (!(await this.resourceIdsOf(socket.readerId, state)).includes(resourceId)) return false;
    const widgets = await this.settings.widgetToggles(socket.readerId, [resourceId]);
    return widgets.readerEnabled && !widgets.disabled.has(`${resourceId}|${plugin}`);
  }

  /** The plugin buttons on a resource page that a tap names, while they show for this card session. */
  actionSlot(socket: AuthenticatedWebSocket, raw: unknown, cardSessionId: string): UiContributionRecord | null {
    const named = (raw ?? {}) as Record<string, unknown>;
    if (named['slot'] !== READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS) return null;
    const ckey = contributionKey(
      Number(named['resourceId']),
      READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS,
      String(named['owner']),
      String(named['key']),
    );
    const record = socket.state?.uiSlots?.contributions.get(ckey);
    return record?.sent && record.cardSessionId === cardSessionId ? record : null;
  }

  cleanup(socket: AuthenticatedWebSocket): void {
    const state = socket.state?.uiSlots;
    if (!state) return;
    state.timers.forEach((timer) => clearTimeout(timer));
    state.timers.clear();
    if (state.flushTimer) clearTimeout(state.flushTimer);
    if (state.invalidateTimer) clearTimeout(state.invalidateTimer);
    state.flushTimer = null;
    state.invalidateTimer = null;
    state.inflight.clear();
  }

  /**
   * UI_RENDER_REPORT: the reader dropped a contribution. Firmware sends
   * `{resourceId, slot, owner, key, revision, status: 'skipped', reason}`; older drafts used `status: 'dropped'`.
   */
  renderReport(socket: AuthenticatedWebSocket, payload: Record<string, unknown>): void {
    const state = socket.state?.uiSlots;
    if (!state || typeof payload?.owner !== 'string' || !REPORT_STATUSES.includes(String(payload.status))) return;
    const record = state.contributions.get(
      contributionKey(Number(payload.resourceId), String(payload.slot), payload.owner, String(payload.key)),
    );
    if (!record || payload.revision !== record.revision) return;
    const reason = String(payload.reason ?? 'dropped')
      .replace(/[^a-z0-9_-]/gi, '')
      .slice(0, 32);
    record.status = 'skipped';
    record.reason = `reader-${reason || 'dropped'}`;
  }

  /** Other API instances: the usage changes made here, and the admin view of readers held here (ATT-1163). */
  onModuleInit(): void {
    this.router?.on(USAGE_CHANGED, (resourceId: number) => this.invalidateResource(resourceId));
    this.router?.handle(CONTRIBUTIONS, (readerId: number) => this.contributionsOf(readerId));
    this.router?.on(SYNC, (readerId: number | null) => this.syncReader(readerId ?? undefined));
  }

  /** The reader's slot contributions, from whichever instance holds it (the admin view). */
  async contributionsAnywhere(readerId: number): Promise<ReturnType<UiSlotService['contributionsOf']>> {
    const local = this.contributionsOf(readerId);
    if (local.length > 0 || !this.router?.cluster.enabled || this.router.localSockets(readerId).length > 0)
      return local;
    const [holder] = await this.router.holders(readerId).catch(rethrowValkeyUnavailable);
    if (!holder) return local;
    return this.router.cluster.bus.request(holder, CONTRIBUTIONS, readerId, CONTRIBUTIONS_TIMEOUT_MS);
  }

  /** This instance's view of the reader's slot contributions. */
  contributionsOf(readerId: number) {
    const socket = [...this.websocketService.sockets.values()].find((s) => s.readerId === readerId);
    return [...(socket?.state.uiSlots?.contributions.values() ?? [])].map(
      ({ plugin, resourceId, slot, key, status, reason }) => ({ plugin, resourceId, slot, key, status, reason }),
    );
  }

  /** `scope.readerId` / `scope.resourceId` narrow the readers; bursts become one sync per reader. */
  @OnEvent(READER_UI_INVALIDATE_EVENT)
  @OnEvent(remoteEvent(READER_UI_INVALIDATE_EVENT))
  onInvalidate(event: ReaderUiInvalidation): void {
    const { readerId, resourceId } = event.scope ?? {};
    for (const socket of this.websocketService.sockets.values()) {
      const state = socket.state?.uiSlots;
      if (socket.readerId == null || !state?.capabilities) continue;
      if (readerId !== undefined && readerId !== socket.readerId) continue;
      if (resourceId !== undefined && state.resourceIds && !state.resourceIds.includes(resourceId)) continue;
      if (state.invalidateTimer) continue;
      state.invalidateTimer = setTimeout(() => {
        state.invalidateTimer = null;
        void this.sync(socket);
      }, UI_INVALIDATE_DEBOUNCE_MS);
      state.invalidateTimer.unref?.();
    }
  }

  /**
   * A usage starting, ending or being taken over changes `sessionActive`, and with it where a plugin puts its
   * details text (the reader shows the session slot only while a usage is active). Re-evaluated per resource;
   * the per-slot rate limit still applies.
   */
  @OnEvent(ResourceSessionStartedEvent.EVENT_NAME)
  onUsageStarted(event: ResourceSessionStartedEvent): void {
    // Door actions fire this event too, stored already ended: they never make a usage active.
    if (event.usage?.usageAction !== ResourceUsageAction.Usage) return;
    this.usageChanged(event.usage.resourceId);
  }

  @OnEvent(ResourceUsageSessionEndedEvent.EVENT_NAME)
  onUsageEnded(event: ResourceUsageSessionEndedEvent): void {
    this.usageChanged(event.usage.resourceId);
  }

  @OnEvent(ResourceUsageSessionTakenOverEvent.EVENT_NAME)
  onUsageTakenOver(event: ResourceUsageSessionTakenOverEvent): void {
    this.usageChanged(event.resource.id);
  }

  /** A usage changed on this instance: the readers of the resource re-evaluate here and on the other instances. */
  private usageChanged(resourceId: number): void {
    if (this.router) this.router.everywhere(USAGE_CHANGED, resourceId, () => this.invalidateResource(resourceId));
    else this.invalidateResource(resourceId);
  }

  private invalidateResource(resourceId: number): void {
    this.onInvalidate({ scope: { resourceId } } as ReaderUiInvalidation);
  }

  /** Attaching or detaching resources changes which rows the reader shows, so its slot content must follow. */
  @OnEvent(ReaderUpdatedEvent.EVENT_NAME)
  @OnEvent(remoteEvent(ReaderUpdatedEvent.EVENT_NAME))
  onReaderUpdated(event: ReaderUpdatedEvent): void {
    const resourceIds = event.reader.resources?.map((resource) => resource.id) ?? null;
    for (const socket of this.websocketService.sockets.values()) {
      const state = socket.state?.uiSlots;
      if (state && socket.readerId === event.reader.id) state.resourceIds = resourceIds;
    }
    this.syncReader(event.reader.id);
  }

  /** Public slots follow the default language. */
  @OnEvent('settings.default-language')
  @OnEvent(remoteEvent('settings.default-language'))
  onDefaultLanguage(language: 'en' | 'de'): void {
    this.defaultLanguage = language;
    this.syncReader(undefined);
  }

  /** As {@link syncReader}, on every API instance (a settings change made here, ATT-1163). */
  syncReaderEverywhere(readerId: number | undefined): void {
    if (!this.router) return this.syncReader(readerId);
    this.router.everywhere(SYNC, readerId ?? null, () => this.syncReader(readerId));
  }

  syncReader(readerId: number | undefined): void {
    for (const socket of this.websocketService.sockets.values()) {
      if (readerId === undefined || socket.readerId === readerId) void this.sync(socket);
    }
  }

  async sync(socket: AuthenticatedWebSocket): Promise<void> {
    const state = socket.state?.uiSlots;
    if (!state || socket.readerId == null) return;
    state.lateSyncAllowed = true;
    await this.run(socket, state);
  }

  /**
   * Providers a sync did not wait for have answered: without another sync their content, such as the buttons of the
   * person who just signed in, would stay away until something else changes.
   */
  private syncLate(socket: AuthenticatedWebSocket, state: UiSlotsState): void {
    if (!state.lateSyncAllowed || socket.state?.uiSlots !== state) return;
    state.lateSyncAllowed = false;
    void this.run(socket, state);
  }

  private async run(socket: AuthenticatedWebSocket, state: UiSlotsState): Promise<void> {
    if (state.syncing) {
      state.resync = true;
      return;
    }
    state.syncing = true;
    try {
      do {
        state.resync = false;
        await this.syncOnce(socket, state);
      } while (state.resync);
      this.synced.forEach((listener) => listener(socket));
    } catch (error) {
      this.logger.warn(`Slot sync failed for reader ${socket.readerId}: ${(error as Error).message}`);
    } finally {
      state.syncing = false;
    }
  }

  /**
   * The reader signed out. Also called when no card session was live any more (the server timer ended it and
   * already sent the public rows): the reader still wipes its row statuses on sign-out, so they go out again.
   */
  readerSignedOut(socket: AuthenticatedWebSocket): void {
    this.forgetSessionSlot(socket);
    this.privacySync(socket);
  }

  private privacySync(socket: AuthenticatedWebSocket): void {
    const state = socket.state?.uiSlots;
    if (!state) return;
    state.privacyFlush = true;
    void this.sync(socket);
  }

  /**
   * The reader clears its session slot, the texts of its resource page and its list row statuses on sign-out (a row received during the card
   * session may be the holder's own and must not show on the lock screen); whatever it should show there
   * afterwards is sent again.
   */
  private forgetSessionSlot(socket: AuthenticatedWebSocket): void {
    for (const record of socket.state?.uiSlots?.contributions.values() ?? []) {
      if (
        record.slot === READER_UI_SLOTS.RESOURCE_DETAILS_SESSION ||
        record.slot === READER_UI_SLOTS.RESOURCE_DETAILS_STATUS ||
        record.slot === READER_UI_SLOTS.RESOURCE_DETAILS_CARD ||
        record.slot === READER_UI_SLOTS.RESOURCE_LIST_ROW_STATUS
      )
        record.hash = FORGOTTEN;
    }
  }

  private freshState(capabilities: ReaderUiCapabilities | null): UiSlotsState {
    return {
      capabilities,
      inflight: new Map(),
      revisions: new Map(),
      contributions: new Map(),
      resourceIds: null,
      pendingProviders: new Set(),
      missedProviders: new Set(),
      lateSyncAllowed: true,
      limiter: new UiSlotRateLimiter(READER_UI_TIMING.slotUpdateMinIntervalMs),
      timers: new Map(),
      flushTimer: null,
      invalidateTimer: null,
      syncing: false,
      resync: false,
      privacyFlush: false,
    };
  }

  private async syncOnce(socket: AuthenticatedWebSocket, state: UiSlotsState): Promise<void> {
    const cardSessionId = this.cardSessions.current(socket)?.id;
    const pass: Pass = { socket, state, now: Date.now(), privacy: state.privacyFlush, blockedFor: 0, cardSessionId };
    state.privacyFlush = false;
    // Another user's content must not stay on screen while the providers run (up to their timeout).
    if (pass.privacy) this.retireForeignUserContent(pass);
    const { desired, keep } = await this.desired(socket, state);
    if (this.cardSessions.current(socket)?.id !== cardSessionId) {
      // Signed in/out during the await: these results may belong to the previous user. A new pass runs.
      state.privacyFlush = true;
      state.resync = true;
      return;
    }
    pass.now = Date.now();
    for (const [ckey, record] of [...state.contributions]) {
      if (desired.has(ckey)) continue;
      // A busy provider keeps its content, except user content at sign-in/out.
      const kept = keep.has(pendingKey(record.plugin, record.resourceId)) && !(pass.privacy && record.userScoped);
      if (!kept) this.retire(pass, ckey, record);
    }
    for (const [ckey, want] of desired) this.apply(pass, ckey, want);
    if (pass.blockedFor > 0 && !state.flushTimer) {
      state.flushTimer = setTimeout(() => {
        state.flushTimer = null;
        void this.sync(socket);
      }, pass.blockedFor + 5);
      state.flushTimer.unref?.();
    }
  }

  /** Removes user-scoped records sent under another card session than the current one. */
  private retireForeignUserContent(pass: Pass): void {
    for (const [ckey, record] of [...pass.state.contributions]) {
      if (record.userScoped && record.cardSessionId !== pass.cardSessionId) this.retire(pass, ckey, record);
    }
  }

  private async desired(socket: AuthenticatedWebSocket, state: UiSlotsState): Promise<Collected> {
    const empty: Collected = { desired: new Map(), keep: new Set() };
    const providers = this.registry.providers();
    if (providers.length === 0) return empty;
    const readerId = socket.readerId as number;
    const caps = state.capabilities;
    const resourceIds = await this.resourceIdsOf(readerId, state);
    const skipReason = this.readerSkipReason(caps, readerId);
    if (skipReason || !caps) {
      // Nothing is sent, but the admin view says why this reader shows no plugin content.
      for (const resourceId of resourceIds)
        for (const { plugin } of providers)
          skipProvider(empty.desired, plugin, resourceId, 'reader', skipReason ?? 'old-firmware');
      return empty;
    }
    const widgets = await this.settings.widgetToggles(readerId, resourceIds);
    const card = this.cardSessions.current(socket);
    const active = await this.activeUsage.activeResourceIds(resourceIds);
    return collectContributions({
      caps,
      readerId,
      resourceIds,
      providers,
      userId: card?.userId,
      sessionActive: (resourceId) => active.has(resourceId),
      language: card?.language ?? (await this.publicLanguage()),
      enabled: (resourceId, plugin) => widgets.readerEnabled && !widgets.disabled.has(`${resourceId}|${plugin}`),
      pending: state.pendingProviders,
      missed: state.missedProviders,
      onMissedSettled: () => this.syncLate(socket, state),
      warn: (message) => this.logger.warn(message),
    });
  }

  private async resourceIdsOf(readerId: number, state: UiSlotsState): Promise<number[]> {
    if (state.resourceIds) return state.resourceIds;
    const loaded = (await this.attractapService.findReaderById(readerId))?.resources?.map((r) => r.id) ?? [];
    // A reader update during the read already stored newer ids.
    state.resourceIds ??= loaded;
    return state.resourceIds;
  }

  private async publicLanguage(): Promise<'en' | 'de'> {
    if (!this.defaultLanguage) this.defaultLanguage = await this.settingsService.getDefaultLanguage();
    return this.defaultLanguage;
  }

  /** Why a whole reader gets no plugin content, or null when it can show some. */
  private readerSkipReason(caps: ReaderUiCapabilities | null, readerId: number): string | null {
    if (!caps || caps.schemaVersion < 1) return 'old-firmware';
    if (caps.components.length === 0) return 'no-screen';
    return this.alerts.isReaderSuspended(readerId) ? 'crash-loop-suspended' : null;
  }

  /** A contribution the provider no longer returns: remove it from the reader if it may still show it. */
  private retire(pass: Pass, ckey: string, record: UiContributionRecord): void {
    if (record.sent) {
      if (!this.mayUpdate(pass, record, record)) return;
      this.send(pass, record, null);
    }
    pass.state.contributions.delete(ckey);
    this.clearTimer(pass.state, ckey);
  }

  private apply(pass: Pass, ckey: string, want: Desired): void {
    const { state } = pass;
    const have = state.contributions.get(ckey);
    if (have && have.hash === want.record.hash && have.status === want.record.status) return;
    if (want.tree === null) {
      // Skipped now (expired, invalid, over budget...): content the reader shows must go.
      if (have?.sent && !this.mayUpdate(pass, have, have)) return;
      const revision = have?.sent ? this.send(pass, have, null) : (state.revisions.get(ckey) ?? 0);
      state.contributions.set(ckey, { ...want.record, revision, sent: false });
      this.clearTimer(state, ckey);
      return;
    }
    // The first contribution of a slot is part of the initial sync; only updates to it are rate limited.
    if (!this.mayUpdate(pass, have, want.record)) return;
    const next: UiContributionRecord = { ...want.record, revision: 0, sent: true };
    if (next.userScoped) next.cardSessionId = pass.cardSessionId;
    next.revision = this.send(pass, next, want.tree);
    state.contributions.set(ckey, next);
    this.armExpiry(pass.socket, state, ckey, next.expiresAtMs);
  }

  /** Rate limit per resource and slot. A first send always passes; sign-in/out bypasses it for user content. */
  private mayUpdate(
    pass: Pass,
    have: UiContributionRecord | undefined,
    target: { resourceId: number; slot: string },
  ): boolean {
    if (pass.privacy && have && (have.userScoped || have.hash === FORGOTTEN)) return true;
    const wait = pass.state.limiter.take(`${target.resourceId}|${target.slot}`, pass.now);
    if (wait === 0 || !have) return true;
    pass.blockedFor = Math.max(pass.blockedFor, wait);
    return false;
  }

  /** Sends the next revision of a contribution and returns it. */
  private send(
    pass: Pass,
    record: Pick<UiContributionRecord, 'resourceId' | 'slot' | 'plugin' | 'key' | 'expiresAtMs'>,
    tree: unknown | null,
  ): number {
    const ckey = contributionKey(record.resourceId, record.slot, record.plugin, record.key);
    const revision = (pass.state.revisions.get(ckey) ?? 0) + 1;
    pass.state.revisions.set(ckey, revision);
    pass.state.inflight.set(ckey, revision);
    const payload = {
      resourceId: record.resourceId,
      slot: record.slot,
      revision,
      owner: record.plugin,
      key: record.key,
      serverNowMs: Date.now(),
      ...(record.expiresAtMs === undefined || tree === null ? {} : { expiresAtMs: record.expiresAtMs }),
      tree,
    };
    void pass.socket.sendMessage(new AttractapEvent(AttractapEventType.UI_SLOT_UPDATE, payload)).catch(() => undefined);
    return revision;
  }

  private armExpiry(socket: AuthenticatedWebSocket, state: UiSlotsState, ckey: string, expiresAtMs?: number): void {
    this.clearTimer(state, ckey);
    if (expiresAtMs === undefined) return;
    const timer = setTimeout(
      () => {
        state.timers.delete(ckey);
        void this.sync(socket);
      },
      Math.max(0, expiresAtMs - Date.now()) + 50,
    );
    timer.unref?.();
    state.timers.set(ckey, timer);
  }

  private clearTimer(state: UiSlotsState, ckey: string): void {
    const timer = state.timers.get(ckey);
    if (timer) clearTimeout(timer);
    state.timers.delete(ckey);
  }
}

/** Gateway retry loop: a pending retry is dropped once newer content for the same contribution or screen exists. */
export function isUiMessageSuperseded(
  socket: AuthenticatedWebSocket,
  message: { data: { type: string; payload?: Record<string, unknown> } },
): boolean {
  if (message.data.type !== AttractapEventType.UI_SLOT_UPDATE) return isScreenMessageSuperseded(socket, message.data);
  const p = message.data.payload ?? {};
  const latest = socket.state?.uiSlots?.inflight.get(
    contributionKey(Number(p['resourceId']), String(p['slot']), String(p['owner']), String(p['key'])),
  );
  return latest !== undefined && typeof p['revision'] === 'number' && latest > p['revision'];
}
