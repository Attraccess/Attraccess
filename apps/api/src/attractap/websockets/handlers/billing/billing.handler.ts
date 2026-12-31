import type { UserRecord } from '@attraccess/application-models';
import { userCurrencyToDbCurrency } from '@attraccess/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { isBillingShown } from '../../../../billing/billing-license';
import { MAX_BILLING_AMOUNT } from '../../../../billing/billing-amount';
import { BillingService } from '../../../../billing/charges/billing.service';
import { SumUpService } from '../../../../billing/sumup/sumup.service';
import { LicenseService } from '../../../../license/license.service';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { ResourceActionGuard } from '../resource-action.guard';
import { formatReaderMoney } from './reader-money';
import { ReaderPricesService, readerPriceTable } from './reader-prices.service';
import { ReaderTopUpsService } from './reader-top-ups.service';
import { AuthenticatedWebSocket, AttractapEvent, AttractapEventType } from '../../websocket.types';

@Injectable()
export class AttractapBillingHandler {
  private readonly logger = new Logger(AttractapBillingHandler.name);

  @Inject(SumUpService)
  private sumUpService: SumUpService;

  @Inject(BillingService)
  private billingService: BillingService;

  @Inject(LicenseService)
  private licenseService: LicenseService;

  @Inject(UsersService)
  private usersService: UsersService;

  @Inject(RbacService)
  private rbacService: RbacService;

  @Inject(ResourceListVisibilityService)
  private listVisibility: ResourceListVisibilityService;

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(ReaderPricesService)
  private prices: ReaderPricesService;

  @Inject(ReaderTopUpsService)
  private topUps: ReaderTopUpsService;

  /**
   * Connections that start a top-up right now, with the person and the request: a second tap must not start a second
   * payment. It does not hold up the next person, however long the terminal takes to answer.
   */
  private readonly startingTopUps = new WeakMap<
    AuthenticatedWebSocket,
    { userId: number | null; requestId: unknown }
  >();

  /** The signed-in person's own balance. The reader never names a user. */
  public async handleGetBalance(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.BILLING_GET_BALANCE;
    await this.answer(socket, data, type, async (user) => {
      const [balance, currency, topUpAvailable, runningSession] = await Promise.all([
        this.billingService.getBalance(user.id),
        this.billingService.getConfiguration(),
        this.sumUpService.hasLinkedReaders(),
        this.billingService.hasRunningSession(user.id),
      ]);
      return {
        balance: formatReaderMoney(balance, currency),
        negative: balance < 0,
        topUpAvailable,
        runningSession,
      };
    });
  }

  /** The whole price table of a machine, for the price page. */
  public async handleGetPrices(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.BILLING_GET_PRICES;
    const { resourceId, requestId } = data.payload ?? {};
    if (!(await this.resourceActionGuard.validateResourceAction(socket, resourceId, type, requestId))) return;
    await this.answer(socket, data, type, async (user) => {
      const viewer = { id: user.id, effectivePermissions: await this.rbacService.getEffectivePermissions(user.id) };
      if (!(await this.listVisibility.canSee(viewer, resourceId))) return { resourceId, error: 'RESOURCE_NOT_FOUND' };
      const [currency, prices] = await Promise.all([this.prices.currency(), this.prices.pricesOfMachine(resourceId)]);
      return { resourceId, ...readerPriceTable(prices, currency, user.billingFactor) };
    });
  }

  /**
   * Starts a payment of whole major units at a terminal and watches it for the reader. The answer names the
   * transaction, so that the result cannot be taken for the one of an earlier payment.
   */
  public async handleStartTopUp(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.BILLING_TOPUP_START;
    const requestId = data.payload?.requestId;
    const userId = socket.state.verifiedUserId;
    const running = this.startingTopUps.get(socket);
    if (running && running.userId === userId) {
      this.logger.warn(`Refusing a second top-up request of client ${socket.id}`);
      // The same request again is answered once, by the payment it started.
      if (running.requestId !== requestId)
        await this.answer(socket, data, type, async () => ({ error: 'TOPUP_IN_PROGRESS' }));
      return;
    }
    const starting = { userId, requestId };
    this.startingTopUps.set(socket, starting);
    try {
      let started: { id: number; userId: number; amount: number } | undefined;
      await this.answer(socket, data, type, async (user) => {
        const currency = await this.billingService.getConfiguration();
        const { amount } = data.payload;
        const credits =
          Number.isSafeInteger(amount) && amount > 0 ? userCurrencyToDbCurrency(amount, currency.minorUnit) : 0;
        if (credits < 1 || credits > MAX_BILLING_AMOUNT) return { error: 'INVALID_AMOUNT' };
        if (!(await this.sumUpService.getIsEnabled())) return { error: 'SUMUP_NOT_ENABLED' };
        const terminal = await this.pickTerminal();
        if (!terminal) return { error: 'NO_SUMUP_TERMINALS_AVAILABLE' };
        // Signed out meanwhile: nobody is there to pay.
        if (socket.state.verifiedUserId !== user.id) return { error: 'USER_NOT_AUTHENTICATED' };
        const transaction = await this.sumUpService.topUpWithReader(user.id, terminal.id, credits);
        started = { id: transaction.id, userId: user.id, amount: credits };
        return { topUpId: transaction.id, amount: formatReaderMoney(credits, currency), terminal: terminal.name ?? '' };
      });
      if (started && socket.state.verifiedUserId === started.userId)
        this.topUps.watch(socket, started, data.payload?.cardSessionId);
    } finally {
      if (this.startingTopUps.get(socket) === starting) this.startingTopUps.delete(socket);
    }
  }

  /** The person signed out or the connection closed. */
  public endReaderSession(socket: AuthenticatedWebSocket): void {
    this.topUps.stop(socket);
  }

  /** A paired terminal, or else the first one. */
  private async pickTerminal() {
    const terminals = (await this.sumUpService.getReaders()) ?? [];
    return terminals.find((terminal) => terminal.status === 'paired') ?? terminals[0];
  }

  /**
   * Answers a billing request of the signed-in person, echoing its request id. Nothing is sent when somebody else, or
   * nobody, is signed in by the time the answer is there.
   */
  private async answer(
    socket: AuthenticatedWebSocket,
    request: AttractapEvent['data'],
    type: AttractapEventType,
    answerFor: (user: UserRecord) => Promise<Record<string, unknown>>,
  ): Promise<void> {
    const userId = socket.state.verifiedUserId;
    const payload = await this.answerOrError(userId, type, answerFor);
    if (socket.state.verifiedUserId !== userId) return;
    const requestId = request.payload?.requestId;
    await socket.sendMessage(
      new AttractapEvent(type, {
        ...payload,
        ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}),
      }),
    );
  }

  private async answerOrError(
    userId: number | null,
    type: AttractapEventType,
    answerFor: (user: UserRecord) => Promise<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    if (userId == null) return { error: 'USER_NOT_AUTHENTICATED' };
    try {
      if (!(await isBillingShown(this.licenseService))) return { error: 'BILLING_NOT_LICENSED' };
      const user = await this.usersService.findOne({ id: userId });
      if (!user || user.isDisabled) return { error: 'USER_NOT_FOUND' };
      return await answerFor(user);
    } catch (error) {
      this.logger.error(`${type} failed: ${(error as Error).message}`);
      return { error: type === AttractapEventType.BILLING_TOPUP_START ? 'SUMUP_TOPUP_FAILED' : 'BILLING_UNAVAILABLE' };
    }
  }

  /** Readers before capabilities.billing: they send minor units and only hear about a refusal. */
  public async handleBillingRequestTopup(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    try {
      if (!(await isBillingShown(this.licenseService))) {
        this.logger.warn('BILLING_REQUEST_TOPUP received but billing is not licensed or hidden');
        await socket.sendMessage(
          new AttractapEvent(AttractapEventType.BILLING_REQUEST_TOPUP, { error: 'BILLING_NOT_LICENSED' }),
        );
        return;
      }

      const enabled = await this.sumUpService.getIsEnabled();
      if (!enabled) {
        this.logger.warn('BILLING_REQUEST_TOPUP received but SumUp is not enabled');
        await socket.sendMessage(
          new AttractapEvent(AttractapEventType.BILLING_REQUEST_TOPUP, { error: 'SUMUP_NOT_ENABLED' }),
        );
        return;
      }

      const userId = socket.state.verifiedUserId;
      if (!userId) {
        this.logger.warn('BILLING_REQUEST_TOPUP received but no authenticated user is set on socket');
        await socket.sendMessage(
          new AttractapEvent(AttractapEventType.BILLING_REQUEST_TOPUP, { error: 'USER_NOT_AUTHENTICATED' }),
        );
        return;
      }

      const { amountCents } = data.payload as { amountCents: number };
      if (typeof amountCents !== 'number' || !Number.isInteger(amountCents) || amountCents <= 0) {
        this.logger.warn(`BILLING_REQUEST_TOPUP invalid amount (${typeof amountCents}) from client ${socket.id}`);
        await socket.sendMessage(
          new AttractapEvent(AttractapEventType.BILLING_REQUEST_TOPUP, { error: 'INVALID_AMOUNT' }),
        );
        return;
      }

      const preferred = await this.pickTerminal();
      if (!preferred) {
        this.logger.warn('BILLING_REQUEST_TOPUP requested but no SumUp readers are linked');
        await socket.sendMessage(
          new AttractapEvent(AttractapEventType.BILLING_REQUEST_TOPUP, { error: 'NO_SUMUP_TERMINALS_AVAILABLE' }),
        );
        return;
      }

      await this.sumUpService.topUpWithReader(userId, preferred.id, amountCents);
      this.logger.debug(`Started SumUp top-up for user ${userId} on reader ${preferred.id} amount ${amountCents}`);
    } catch (err) {
      this.logger.error(`handleBillingRequestTopup error: ${(err as Error).message}`);
      await socket.sendMessage(
        new AttractapEvent(AttractapEventType.BILLING_REQUEST_TOPUP, {
          error: 'SUMUP_TOPUP_FAILED',
          details: (err as Error).message,
        }),
      );
    }
  }
}
