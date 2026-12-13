import { BillingTransactionStatus } from '@attraccess/application-models';
import { Injectable, Logger } from '@nestjs/common';
import { BillingService } from '../../../../billing/charges/billing.service';
import { SumUpService } from '../../../../billing/sumup/sumup.service';
import { AttractapEvent, AttractapEventType, type AuthenticatedWebSocket } from '../../websocket.types';
import { CardSessionService } from '../ui/card-session.service';
import { formatReaderMoney } from './reader-money';

/** The reader waits two minutes; the last check runs shortly after, so a payment in its last seconds still counts. */
export const TOP_UP_WATCH_MS = 125_000;
export const TOP_UP_CHECK_INTERVAL_MS = 3_000;

const OPEN = 1;

interface Watch {
  timer?: ReturnType<typeof setTimeout>;
}

/** The outcome of a top-up the reader waits for (BILLING_TOPUP_RESULT). */
export interface ReaderTopUpResult {
  topUpId: number;
  status: 'paid' | 'failed';
  amount: string;
  /** The balance after the payment; only with `paid`. */
  balance?: string;
}

/**
 * Tells a reader how the top-up its signed-in person waits for ended. The watch belongs to one connection, one person
 * and one transaction, and only looks: the webhook and the regular check settle the payment without it. It asks the
 * database and SumUp itself, so it also works when the webhook reached another API instance.
 */
@Injectable()
export class ReaderTopUpsService {
  private readonly logger = new Logger(ReaderTopUpsService.name);
  private readonly watches = new WeakMap<AuthenticatedWebSocket, Watch>();

  constructor(
    private readonly sumUp: SumUpService,
    private readonly billing: BillingService,
    private readonly cardSessions: CardSessionService,
  ) {}

  /** Replaces an earlier watch of the connection: a reader waits for one payment at a time. */
  watch(
    socket: AuthenticatedWebSocket,
    topUp: { id: number; userId: number; amount: number },
    cardSessionId: unknown,
  ): void {
    this.stop(socket);
    const watch: Watch = {};
    this.watches.set(socket, watch);
    const until = Date.now() + TOP_UP_WATCH_MS;
    const isWaiting = () =>
      this.watches.get(socket) === watch && socket.readyState === OPEN && socket.state.verifiedUserId === topUp.userId;

    const check = async () => {
      if (!isWaiting()) return this.drop(socket, watch);
      // The reader does not time its login out while it waits, and nobody touches it meanwhile.
      this.cardSessions.resume(socket, cardSessionId, topUp.userId);
      const result = await this.resultOf(topUp);
      if (!isWaiting()) return this.drop(socket, watch);
      if (result) {
        this.drop(socket, watch);
        await socket.sendMessage(new AttractapEvent(AttractapEventType.BILLING_TOPUP_RESULT, result));
        return;
      }
      if (Date.now() >= until) return this.drop(socket, watch);
      schedule();
    };
    const schedule = () => {
      watch.timer = setTimeout(() => {
        void check().catch((error: Error) => this.logger.warn(`Top-up watch of ${topUp.id} ended: ${error.message}`));
      }, TOP_UP_CHECK_INTERVAL_MS);
      watch.timer.unref?.();
    };
    schedule();
  }

  /** The person signed out or the connection closed. The payment goes on. */
  stop(socket: AuthenticatedWebSocket): void {
    const watch = this.watches.get(socket);
    if (watch) this.drop(socket, watch);
  }

  private drop(socket: AuthenticatedWebSocket, watch: Watch): void {
    clearTimeout(watch.timer);
    if (this.watches.get(socket) === watch) this.watches.delete(socket);
  }

  /** Null while nothing is decided, also when SumUp does not know the payment yet or does not answer. */
  private async resultOf(topUp: { id: number; userId: number; amount: number }): Promise<ReaderTopUpResult | null> {
    try {
      const status = await this.sumUp.checkTopUp(topUp.id);
      if (status !== BillingTransactionStatus.Completed && status !== BillingTransactionStatus.Failed) return null;
      const currency = await this.billing.getConfiguration();
      const amount = formatReaderMoney(topUp.amount, currency);
      if (status === BillingTransactionStatus.Failed) return { topUpId: topUp.id, status: 'failed', amount };
      const balance = await this.billing.getBalance(topUp.userId);
      return { topUpId: topUp.id, status: 'paid', amount, balance: formatReaderMoney(balance, currency) };
    } catch (error) {
      this.logger.debug(`Top-up ${topUp.id} has no result yet: ${(error as Error).message}`);
      return null;
    }
  }
}
