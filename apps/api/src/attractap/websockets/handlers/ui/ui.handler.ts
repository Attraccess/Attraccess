import { Inject, Injectable, Logger } from '@nestjs/common';
import { PANIC_CLASS_RESET_REASONS } from '@attraccess/plugins-backend-sdk';
import { ReaderUiAlertsService } from '../../../../plugin-system/reader-ui/reader-ui-alerts.service';
import { type AttractapEvent, type AuthenticatedWebSocket } from '../../websocket.types';
import { CardSessionService } from './card-session.service';
import { UiScreenService } from './ui-screen.service';
import { UiSlotService } from './ui-slot.service';
import { UiStepService } from './ui-step.service';

/**
 * Reader-to-server UI messages. These handlers only record answers and state; they cannot start, stop or
 * authorize anything, and they deliberately do not inject the usage service.
 */
@Injectable()
export class AttractapUiHandler {
  private readonly logger = new Logger(AttractapUiHandler.name);

  @Inject(UiStepService)
  private steps: UiStepService;

  @Inject(UiSlotService)
  private slots: UiSlotService;

  @Inject(UiScreenService)
  private screens: UiScreenService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(ReaderUiAlertsService)
  private alerts: ReaderUiAlertsService;

  /** Called from READER_FIRMWARE_INFO with the validated payload fields. */
  public async onFirmwareInfo(socket: AuthenticatedWebSocket, payload: Record<string, unknown>) {
    const readerId = socket.readerId;
    const resetReason = typeof payload?.resetReason === 'string' ? payload.resetReason : null;
    // esp_reset_reason() keeps its value until the next reset, so a reconnect of a long-running reader
    // reports the same reason again. `uptimeMs` (optional) tells a fresh boot from a reconnect.
    const freshBoot = typeof payload?.uptimeMs !== 'number' || payload.uptimeMs < 120_000;
    if (
      readerId != null &&
      freshBoot &&
      resetReason &&
      (PANIC_CLASS_RESET_REASONS as readonly string[]).includes(resetReason)
    ) {
      this.alerts.touchCrash(readerId);
      await this.alerts
        .raise('crash-loop', `Reader reset with ${resetReason}; plugin contributions are suspended`, { readerId })
        .catch(() => undefined);
    }
    const capabilities = payload?.capabilities as { ui?: unknown } | undefined;
    await this.slots.onFirmwareInfo(socket, capabilities?.ui);
  }

  public handleStepResult(socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']) {
    const payload = eventData.payload ?? {};
    // The reader is still signed in while it answers, so the card session must not run out underneath.
    this.cardSessions.resume(socket, payload.cardSessionId, socket.state?.verifiedUserId);
    this.steps.handleResult(socket, payload);
  }

  /** A tap on a plugin screen or button. */
  public async handleAction(socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']) {
    await this.screens.handleAction(socket, eventData.payload ?? {});
  }

  public handleScreenDismissed(socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']) {
    this.screens.handleDismissed(socket, eventData.payload ?? {});
  }

  public handleRenderReport(socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']) {
    this.slots.renderReport(socket, eventData.payload ?? {});
  }

  /**
   * Ends the named card session. Returns true when that was the login of the verified user (the reader
   * signed out by itself, logout or timeout); the gateway then ends the login as on READER_SESSION_ENDED.
   * False for an unknown or older card session: a user who tapped since stays signed in.
   */
  public handleCardSessionEnded(socket: AuthenticatedWebSocket, eventData: AttractapEvent['data']): boolean {
    const id = eventData.payload?.cardSessionId;
    if (typeof id !== 'string') {
      this.logger.debug('CARD_SESSION_ENDED without cardSessionId ignored');
      return false;
    }
    const session = socket.state?.cardSession;
    return Boolean(
      this.cardSessions.end(socket, id, 'reader') && session && socket.state.verifiedUserId === session.userId,
    );
  }

  /**
   * The reader's login ended (READER_SESSION_ENDED): its card session ends with it. Without a live one (the
   * server timer expired it first) the reader's cleared row statuses are still sent again, and the expired
   * session can no longer be revived.
   */
  public endCardSession(socket: AuthenticatedWebSocket) {
    if (!socket.state) return;
    if (socket.state.cardSession) {
      this.cardSessions.end(socket, socket.state.cardSession.id, 'reader');
      return;
    }
    this.cardSessions.end(socket, null, 'reader');
    this.slots.readerSignedOut(socket);
  }

  /** Socket closed: steps are discarded and timers released. */
  public cleanup(socket: AuthenticatedWebSocket) {
    this.steps.discardAll(socket);
    if (socket.state) this.cardSessions.end(socket, null, 'disconnect');
    if (socket.state) socket.state.uiScreen = undefined;
    this.slots.cleanup(socket);
  }
}
