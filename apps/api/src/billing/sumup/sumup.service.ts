import { LicenseService } from '../../license/license.service';
import { isBillingLicensed } from '../billing-license';
import { billingTransactionAuditEvent } from '../../audit/policies/billing';
import { BillingTransactionRecord, BillingTransactionStatus } from '@attraccess/application-models';

import { BadRequestException, Injectable, Logger, Inject } from '@nestjs/common';

import { NotFoundError, SumUp } from '@sumup/sdk';

import { AUDIT_RECORDER, AuditRecorder } from '../../audit/recorder/audit-event';

import { EncryptionService } from '../../encryption/encryption.service';

import { CronTimer } from '../../metrics/instrumentation/cron/cron.helper';

import { ExternalCallTimer } from '../../metrics/instrumentation/external/external.helper';

import { SettingsService } from '../../settings/settings.service';

import { within } from '../../devices/model/deadline';

import { BillingService } from '../charges/billing.service';

import { SumUpMerchantDto } from '../dto/sumup/sumup-merchant.dto';

import { SumUpReaderDto } from '../dto/sumup/sumup-reader.dto';

import { LiveNotificationsService } from '../live-notifications/live-notifications.service';

import { Cron, CronExpression } from '@nestjs/schedule';

import { SumupTransactionCallbackDto, SumupTransactionEventType } from '../dto/sumup/sumup-transaction-callback.dto';
import { assertBillingAmount } from '../billing-amount';
import { bestEffortPush } from '../live-notifications/best-effort-push';
import { BILLING_LEDGER_STORE, BillingLedgerStore } from '../ports/billing-ledger.port';
import { SUMUP_CREDENTIAL_STORE, SumUpCredentialStore } from '../ports/sumup-credentials.port';
import { PendingTopUpSchedule } from './pending-top-up-schedule';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export const SUMUP_TOPUP_TRANSACTION_PREFIX = 'sumup_topup_transaction';
const LINKED_READERS_TTL_MS = 60_000;
/** How long the terminals count as linked after SumUp did not answer, before it is asked again. */
const LINKED_READERS_RETRY_MS = 15_000;
/** The SDK waits without a limit. Only calls that read get one: a checkout given up on may still ask for the money. */
const SUMUP_READ_TIMEOUT_MS = 8_000;
/** The balance page of a reader waits for this one, and the reader gives up after ten seconds. */
const LINKED_READERS_TIMEOUT_MS = 3_000;
/** From this age on, a top-up SumUp does not know is taken as abandoned. */
const TOP_UP_EXPIRY_MS = 24 * 60 * 60_000;

/** The id SumUp gave the payment of a stored top-up, if there is one. */
const sumupIdOf = ({ externalReference }: BillingTransactionRecord) => externalReference?.split(':')[1];

@Injectable()
export class SumUpService {
  constructor(
    @Inject(SUMUP_CREDENTIAL_STORE)
    protected readonly credentialStore: SumUpCredentialStore,
    protected readonly encryptionService: EncryptionService,
    protected readonly settingsService: SettingsService,
    @Inject(BILLING_LEDGER_STORE)
    protected readonly ledgerStore: BillingLedgerStore,
    protected readonly liveNotificationsService: LiveNotificationsService,
    protected readonly billingService: BillingService,
    protected readonly cronTimer: CronTimer,
    protected readonly externalCallTimer: ExternalCallTimer,
    @Inject(AUDIT_RECORDER) protected readonly auditService: AuditRecorder,
    protected readonly licenseService: LicenseService,
  ) {}

  protected readonly logger = new Logger(SumUpService.name);

  async setApiKey(token: string): Promise<void> {
    const sumUp = new SumUp({ apiKey: token });
    const me = await this.externalCallTimer
      .time('sumup', 'me', () => sumUp.get<{ merchant_profile?: { merchant_code?: string } }>({ path: '/v0.1/me' }))
      .catch((error) => {
        this.logger.error('Invalid API key', { error });
        throw new BadRequestException('Invalid API key');
      });

    // /v0.1/me nests the code under merchant_profile, it is not a top-level field
    const merchantCode = me.merchant_profile?.merchant_code;
    if (!merchantCode) {
      this.logger.error('SumUp /v0.1/me returned no merchant_profile.merchant_code');
      throw new BadRequestException('SumUp returned no merchant code for this API key');
    }

    const encryptedApiKey = this.encryptionService.encrypt(token);

    await this.credentialStore.saveCredentials({ encryptedApiKey, merchantCode });
    this.linkedReaders = null;
  }

  async getIsEnabled(): Promise<boolean> {
    const apiKey = await this.credentialStore.getEncryptedApiKey();

    if (apiKey === null) {
      return false;
    }

    try {
      this.encryptionService.decrypt(apiKey);
      return true;
    } catch {
      return false;
    }
  }

  protected async getSumUp(): Promise<SumUp> {
    const apiKeyEncrypted = await this.credentialStore.getEncryptedApiKey();
    if (!apiKeyEncrypted) {
      throw new BadRequestException('SumUp API key not found');
    }

    const apiKey = this.encryptionService.decrypt(apiKeyEncrypted);
    return new SumUp({ apiKey });
  }

  protected async getMerchantCode(): Promise<string> {
    const merchantCode = await this.credentialStore.getMerchantCode();
    if (!merchantCode) {
      throw new BadRequestException('SumUp merchant code not found');
    }
    return merchantCode;
  }

  async getMerchant(): Promise<SumUpMerchantDto> {
    const sumUp = await this.getSumUp();
    const merchantCode = await this.getMerchantCode();
    return (await this.externalCallTimer.time('sumup', 'merchant', () =>
      sumUp.merchants.get(merchantCode),
    )) as unknown as SumUpMerchantDto;
  }

  async getReaders(timeout = SUMUP_READ_TIMEOUT_MS): Promise<SumUpReaderDto[]> {
    // No key stored means SumUp is not set up: there are no readers. A stored key that fails to
    // decrypt still throws from getSumUp(), so broken credentials stay visible.
    if (!(await this.credentialStore.getEncryptedApiKey())) {
      return [];
    }

    const sumUp = await this.getSumUp();
    const merchantCode = await this.getMerchantCode();
    const response = await this.externalCallTimer.time('sumup', 'readers_list', () =>
      sumUp.readers.list(merchantCode, { timeout }),
    );
    return response.items as unknown as SumUpReaderDto[];
  }

  private linkedReaders: { hasReaders: boolean; until: number } | null = null;

  /**
   * Whether a top-up could be started at a terminal. The list comes from SumUp, so the answer is kept for a minute.
   * When SumUp does not answer, the terminals are taken as linked: the top-up itself then reports the failure.
   */
  async hasLinkedReaders(): Promise<boolean> {
    if (!(await this.getIsEnabled())) return false;
    if (this.linkedReaders && this.linkedReaders.until > Date.now()) return this.linkedReaders.hasReaders;
    try {
      const hasReaders = ((await this.getReaders(LINKED_READERS_TIMEOUT_MS)) ?? []).length > 0;
      this.linkedReaders = { hasReaders, until: Date.now() + LINKED_READERS_TTL_MS };
      return hasReaders;
    } catch (error) {
      this.logger.warn(`Could not list the SumUp readers: ${(error as Error).message}`);
      this.linkedReaders = { hasReaders: true, until: Date.now() + LINKED_READERS_RETRY_MS };
      return true;
    }
  }

  async pairReader(pairingCode: string, name: string): Promise<SumUpReaderDto> {
    const sumUp = await this.getSumUp();
    const merchantCode = await this.getMerchantCode();

    try {
      return (await this.externalCallTimer.time('sumup', 'readers_create', () =>
        sumUp.readers.create(merchantCode, { pairing_code: pairingCode.toUpperCase(), name }),
      )) as unknown as SumUpReaderDto;
    } catch (error) {
      this.logger.error('Failed to pair reader', { error });
      throw new BadRequestException(error.error?.message ?? error.message ?? 'Failed to pair reader');
    } finally {
      // Afterwards: a reader that asks meanwhile would store the old list again.
      this.linkedReaders = null;
    }
  }

  async removeReader(readerId: string): Promise<void> {
    const sumUp = await this.getSumUp();
    const merchantCode = await this.getMerchantCode();

    try {
      await this.externalCallTimer.time('sumup', 'readers_delete', async () => {
        try {
          return await sumUp.readers.delete(merchantCode, readerId);
        } catch (error) {
          if (error instanceof Error && error.message.includes('SumUpError: Unexpected non-json response')) {
            return;
          }
          throw error;
        }
      });
    } finally {
      this.linkedReaders = null;
    }
  }

  protected async updateTransactionStatusBySumupServer(sumupTransactionId: string): Promise<void> {
    const transaction = await this.ledgerStore.findTransactionByExternalReference(
      `sumup_topup_transaction:${sumupTransactionId}`,
    );

    if (!transaction) {
      this.logger.error(`updateTransactionStatusBySumupServer: Sumup transaction not found, ${sumupTransactionId}`);
      throw new BadRequestException('Sumup transaction not found');
    }

    await this.settleTopUp(transaction, sumupTransactionId);
  }

  /** Asks SumUp how the payment of a stored top-up stands and stores a new status, unless it is already credited. */
  private async settleTopUp(
    transaction: Pick<BillingTransactionRecord, 'id' | 'status'>,
    sumupTransactionId: string,
  ): Promise<void> {
    const sumup = await this.getSumUp();
    const merchantCode = await this.getMerchantCode();
    const sumUpTransactionData = await this.externalCallTimer.time('sumup', 'transactions', async () => {
      const lookup = sumup.transactions.get(
        merchantCode,
        { client_transaction_id: sumupTransactionId },
        { timeout: SUMUP_READ_TIMEOUT_MS },
      );
      // The SDK's own limit ends with the response headers: a body that stalls would hold up the whole poll.
      const answer = await within(SUMUP_READ_TIMEOUT_MS, lookup);
      if (!answer) throw new Error('SumUp lookup timeout');
      return answer;
    });

    const previousStatus = transaction.status;
    let nextStatus: BillingTransactionStatus;
    switch (sumUpTransactionData.status) {
      case 'CANCELLED':
      case 'FAILED':
      case 'REFUNDED':
        nextStatus = BillingTransactionStatus.Failed;
        break;

      case 'PENDING':
        nextStatus = BillingTransactionStatus.Pending;
        break;

      case 'SUCCESSFUL':
        nextStatus = BillingTransactionStatus.Completed;
        break;

      default: {
        const exhaustiveCheck: never = sumUpTransactionData.status;
        throw new Error(`Unknown sumup transaction status: ${exhaustiveCheck}`);
      }
    }

    if (nextStatus === previousStatus) return;
    // A credited top-up is final. Money paid back at SumUp is taken off the balance by a refund in Attraccess only.
    if (previousStatus === BillingTransactionStatus.Completed) {
      this.logger.warn(
        `Ignored SumUp status ${sumUpTransactionData.status} for top-up ${transaction.id}: the top-up is already credited`,
      );
      return;
    }

    this.logger.debug(
      `updateTransactionStatusBySumupServer: Updating transaction status of ${sumupTransactionId} to ${nextStatus}`,
    );
    const moved = await this.moveTopUp(transaction.id, previousStatus, nextStatus);
    if (!moved) {
      if (nextStatus !== BillingTransactionStatus.Completed) return;
      const current = await this.ledgerStore.findTransactionRecord(transaction.id);
      if (current?.status !== BillingTransactionStatus.Failed) return;
      // The poll gave the top-up up while SumUp was asked here. Asked again, as it may also have been paid back since.
      this.logger.warn(`Top-up ${transaction.id} is paid but was just marked failed: asking SumUp again`);
      await this.settleTopUp(current, sumupTransactionId);
      return;
    }

    this.logger.debug(
      `updateTransactionStatusBySumupServer: Transaction status updated of ${sumupTransactionId} to ${nextStatus}`,
    );
  }

  /**
   * Stores and publishes a new status; the webhook or poll that comes second finds it changed and does nothing.
   * Returns whether this call changed it.
   */
  private async moveTopUp(transactionId: number, from: BillingTransactionStatus, to: BillingTransactionStatus) {
    const updated = await this.ledgerStore.updateTransactionStatus(transactionId, from, to);
    if (!updated) return false;
    // First: the status is stored, so nothing after it may keep the audit entry from being written.
    void this.auditService.record(
      billingTransactionAuditEvent({
        transactionId: updated.id,
        userId: updated.userId,
        amount: updated.amount,
        status: updated.status,
        previousStatus: from,
        source: 'sumup-topup',
      }),
    );
    bestEffortPush(this.publishTopUp(updated), this.logger, `transaction ${updated.id}`);
    return true;
  }

  /** A top-up begun before billing went missing is still settled, but nobody is told about it. */
  private async publishTopUp(updated: BillingTransactionRecord): Promise<void> {
    if (await isBillingLicensed(this.licenseService)) {
      await this.liveNotificationsService.notifyTransactionUpdate(updated);
    }
  }

  /**
   * The current status of a top-up somebody waits for. Reads the database first, where the webhook or a poll of
   * another API instance may have stored it, and asks SumUp while it is still pending.
   */
  async checkTopUp(transactionId: number): Promise<BillingTransactionStatus | null> {
    const transaction = await this.ledgerStore.findTransactionRecord(transactionId);
    if (!transaction) return null;
    const reference = sumupIdOf(transaction);
    if (transaction.status !== BillingTransactionStatus.Pending || !reference) return transaction.status;
    await this.settleTopUp(transaction, reference);
    return (await this.ledgerStore.findTransactionRecord(transactionId))?.status ?? null;
  }

  private pollRunning = false;
  private readonly pollSchedule = new PendingTopUpSchedule();

  @Cron(CronExpression.EVERY_30_SECONDS)
  async processPendingTransactions(): Promise<void> {
    if (this.pollRunning) return;
    this.pollRunning = true;
    try {
      await this.cronTimer.time('sumup_poll', async () => {
        this.logger.debug('processPendingTransactions: starting');

        const pending = await this.ledgerStore.listPendingTransactionsByReferencePrefix(SUMUP_TOPUP_TRANSACTION_PREFIX);
        const due = [
          // Need no answer from SumUp, so they do not wait for their turn.
          ...pending.filter((topUp) => !sumupIdOf(topUp)),
          ...this.pollSchedule.due(pending.filter(sumupIdOf)),
        ];

        this.logger.debug(`processPendingTransactions: checking ${due.length} of ${pending.length} pending top-ups`);

        for (const transaction of due) {
          this.pollSchedule.attempted(transaction.id);
          try {
            await this.pollTopUp(transaction);
          } catch (error) {
            // One top-up that cannot be checked must not stop the others.
            this.logger.warn(`Could not check top-up ${transaction.id}: ${(error as Error).message}`);
          }
        }

        this.logger.debug('processPendingTransactions: finished');
      });
    } finally {
      this.pollRunning = false;
    }
  }

  /** Settles one pending top-up, and gives it up when it is old and SumUp says it does not know it. */
  private async pollTopUp(transaction: BillingTransactionRecord): Promise<void> {
    const sumupTransactionId = sumupIdOf(transaction);
    if (!sumupTransactionId) {
      this.logger.error(`Stored sumup transaction ID is invalid, ${transaction.externalReference}`);
      await this.moveTopUp(transaction.id, BillingTransactionStatus.Pending, BillingTransactionStatus.Failed);
      return;
    }

    try {
      await this.settleTopUp(transaction, sumupTransactionId);
    } catch (error) {
      const age = Date.now() - transaction.createdAt.getTime();
      // Only SumUp's clear "not found": after any other error the member may well have paid.
      if (!(error instanceof NotFoundError) || age <= TOP_UP_EXPIRY_MS) throw error;
      if (await this.moveTopUp(transaction.id, BillingTransactionStatus.Pending, BillingTransactionStatus.Failed)) {
        const hours = Math.floor(age / 3_600_000);
        this.logger.log(`Top-up ${transaction.id} marked failed: SumUp does not know it after ${hours} hours`);
      }
    }
  }

  async topUpWithReader(userId: number, readerId: string, amount: number): Promise<BillingTransactionRecord> {
    assertBillingAmount(amount);
    if (amount < 1) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    const { currency, minorUnit } = await this.billingService.getConfiguration();

    const sumUp = await this.getSumUp();
    const merchantCode = await this.getMerchantCode();

    let returnUrl: string | undefined;
    const publicInternetUrl = await this.settingsService.getPublicInternetUrl();
    if (publicInternetUrl?.startsWith('https://')) {
      returnUrl = publicInternetUrl + '/api/billing/top-up/sumup/callback';
      this.logger.debug('setting returl_url for sumup checkout', { returnUrl });
    }

    // SDK 0.2.6 no longer types `minor_unit`. It is still sent, so the request stays what SumUp has been getting.
    const totalAmount = { currency, value: amount, minor_unit: minorUnit };

    try {
      const checkout = await this.externalCallTimer.time('sumup', 'checkout', () =>
        sumUp.readers.checkouts.create(merchantCode, readerId, {
          description: 'Attraccess Top-up',
          total_amount: totalAmount,
          ...(returnUrl ? { return_url: returnUrl } : {}),
        }),
      );

      const transaction = await this.ledgerStore.insertTransaction({
        userId,
        amount: amount,
        externalReference: `${SUMUP_TOPUP_TRANSACTION_PREFIX}:${checkout.data.client_transaction_id}`,
        status: BillingTransactionStatus.Pending,
      });

      bestEffortPush(
        this.liveNotificationsService.notifyTransactionUpdate(transaction),
        this.logger,
        `transaction ${transaction.id}`,
      );
      void this.auditService.record(
        billingTransactionAuditEvent({
          transactionId: transaction.id,
          userId: transaction.userId,
          amount: transaction.amount,
          status: transaction.status,
          source: 'sumup-topup',
        }),
      );

      return transaction;
    } catch (error) {
      if (error.error?.errors?.detail === 'Not Found' && error.status === 404) {
        throw new BadRequestException('READER_NOT_FOUND');
      }

      throw error;
    }
  }

  async handleTransactionCallback(data: DeepPartial<SumupTransactionCallbackDto>): Promise<void> {
    if (data.event_type !== SumupTransactionEventType.SoloTransactionUpdated) {
      this.logger.warn('Received unknown sumup webhook event', { eventType: data.event_type, fullEvent: data });
      return;
    }

    const transactionId = data.payload?.client_transaction_id;
    if (!transactionId) {
      this.logger.warn('Received sumup webhook event with no transaction id', { fullEvent: data });
      return;
    }

    await this.updateTransactionStatusBySumupServer(transactionId);
  }
}
