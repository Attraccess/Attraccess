import { AllowCrossSiteWrite } from '../common/security/cross-site-write.guard';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { Auth, AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';

import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Req,
  Request,
  Sse,
  Query,
  Delete,
} from '@nestjs/common';

import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Observable } from 'rxjs';

import { finalize, map } from 'rxjs/operators';

import { LicenseModuleType } from '../license/license.service';

import { RequiresLicense } from '../license/require-license.decorator';

import { SseInstrumentation } from '../metrics/instrumentation/sse/sse.helper';

import { ResourceFlowsService } from '../resources/flows/resource-flows.service';

import { BillingService } from './charges/billing.service';

import { BalanceDto } from './dto/balance.dto';

import { BillingConfigurationDto } from './dto/configuration.dto';

import {
  ResourceBillingConfigurationDto,
  ResourceBillingConfigurationValuesDto,
} from './dto/resource-billing-configuration.dto';
import { BillingTransactionDto } from './dto/billing-transaction.dto';
import {
  toBillingTransactionDto,
  toResourceBillingConfigurationValuesDto,
  toTransactionsDto,
} from './dto/billing-dto.mapper';

import { SetBillingConfigurationDto } from './dto/set-configuration.dto';

import { UpdateResourceBillingConfigurationDto } from './dto/update-resource-billing-configuration.dto';

import { LiveNotificationsService } from './live-notifications/live-notifications.service';

import { additionalItemOf } from './additional-item';
import { SumUpService } from './sumup/sumup.service';
import { ListBillingTransactionsQueryDto } from './dto/list-transactions-query.dto';

import { ModifyBalanceDto } from './dto/modify-balance.dto';

import { RefundTransactionDto } from './dto/refund-transaction.dto';

import { TransactionsDto } from './dto/transactions.dto';

import { UsageTransactionDto } from './dto/usage-transaction.dto';

import { PairSumUpReaderDto } from './dto/sumup/pair-sumup-reader.dto';

import { SetSumUpApiKeyDto } from './dto/sumup/set-sumup-apiKey.dto';

import { SumUpConfigurationDto } from './dto/sumup/sumup-configuration.dto';

import { SumUpReaderDto } from './dto/sumup/sumup-reader.dto';

import { SumupTransactionCallbackDto } from './dto/sumup/sumup-transaction-callback.dto';

import { SumupTopUpDto } from './dto/sumup/top-up.dto';
import { ResourceListVisible } from '../resources/visibility/resource-list-visible.interceptor';
import { isResourceManager } from '../resources/visibility/is-resource-manager';
import { RunningPartBillingDto } from './dto/running-part-billing.dto';

@RequiresLicense(LicenseModuleType.BILLING)
@ApiTags('Billing')
@ResourceListVisible()
@Controller()
export class BillingController {
  constructor(
    protected readonly billingService: BillingService,
    protected readonly sumUpService: SumUpService,
    protected readonly liveNotificationsService: LiveNotificationsService,
    protected readonly flowsService: ResourceFlowsService,
    protected readonly sse: SseInstrumentation,
  ) {}

  protected readonly logger = new Logger(BillingController.name);

  @Get('/users/:userId/billing/balance')
  @Auth()
  @ApiOperation({ summary: 'Get the billing balance for a user', operationId: 'getBillingBalance' })
  @ApiResponse({ status: 200, description: 'The billing balance for the user.', type: BalanceDto })
  async getBillingBalance(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<BalanceDto> {
    if (request.user.id !== userId && !request.user.effectivePermissions?.has('billing.manage')) {
      throw new ForbiddenException('You are not allowed to get the billing balance for this user.');
    }

    const balance = await this.billingService.getBalance(userId);
    return { value: balance };
  }

  @Get('/resources/:resourceId/billing/configuration')
  @Auth()
  @ApiOperation({
    summary: 'Get the billing configuration for a resource',
    operationId: 'getResourceBillingConfiguration',
  })
  @ApiResponse({
    status: 200,
    description: 'The billing configuration for the resource.',
    type: ResourceBillingConfigurationDto,
  })
  async getResourceBillingConfiguration(
    @Param('resourceId', ParseIntPipe) resourceId: number,
  ): Promise<ResourceBillingConfigurationDto> {
    const config = await this.billingService.getResourceBillingConfiguration(resourceId);

    const additionalItemsFlowNodes = await this.flowsService.getNodes(
      resourceId,
      ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
    );

    return {
      configuration: toResourceBillingConfigurationValuesDto(config),
      additionalItems: additionalItemsFlowNodes.map(additionalItemOf),
      isBillingEnabled: await this.billingService.isBillingEnabled(resourceId),
    };
  }

  @Post('/resources/:resourceId/billing/configuration')
  @Auth('billing.manage')
  @ApiOperation({
    summary: 'Update the billing configuration for a resource',
    operationId: 'updateResourceBillingConfiguration',
  })
  @ApiResponse({
    status: 200,
    description: 'The billing configuration for the resource has been updated.',
    type: ResourceBillingConfigurationValuesDto,
  })
  async updateResourceBillingConfiguration(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() body: UpdateResourceBillingConfigurationDto,
  ): Promise<ResourceBillingConfigurationValuesDto> {
    return toResourceBillingConfigurationValuesDto(
      await this.billingService.updateResourceBillingConfiguration(resourceId, body),
    );
  }

  @Post('/billing/configuration')
  @Auth('billing.manage')
  @ApiOperation({
    summary: 'Set the billing configuration',
    operationId: 'setBillingConfiguration',
  })
  @ApiResponse({ status: 200, description: 'The billing configuration has been set.', type: BillingConfigurationDto })
  async setBillingConfiguration(@Body() body: SetBillingConfigurationDto): Promise<BillingConfigurationDto> {
    return await this.billingService.setConfiguration(body);
  }

  @Get('/billing/configuration')
  @Auth()
  @ApiOperation({
    summary: 'Get the billing configuration',
    operationId: 'getBillingConfiguration',
  })
  @ApiResponse({ status: 200, description: 'The current billing configuration.', type: BillingConfigurationDto })
  async getBillingConfiguration(): Promise<BillingConfigurationDto> {
    return await this.billingService.getConfiguration();
  }

  @Sse('/billing/transactions/live')
  @Auth()
  async streamEvents(@Request() request: AuthenticatedRequest): Promise<Observable<{ data: BillingTransactionDto }>> {
    this.logger.log(`Client connected to SSE for user ${request.user.id}`);

    const { id: userId } = request.user;
    const subject = this.liveNotificationsService.getTransactionSubject(userId);
    return this.sse.wrap(
      'billing',
      subject.asObservable().pipe(
        map(({ data }) => ({ data: toBillingTransactionDto(data) })),
        finalize(() => this.liveNotificationsService.deleteSubjectIfUnobserved(userId)),
      ),
    );
  }

  @Get('/users/:userId/billing/transactions')
  @Auth()
  @ApiOperation({ summary: 'Get the billing transactions for a user', operationId: 'getBillingTransactions' })
  @ApiResponse({
    status: 200,
    description: 'The billing transactions for the user.',
    type: TransactionsDto,
  })
  async getBillingTransactions(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: ListBillingTransactionsQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<TransactionsDto> {
    if (userId !== request.user.id && !request.user.effectivePermissions?.has('billing.manage')) {
      throw new ForbiddenException('You are not allowed to get the billing transactions for this user.');
    }

    return toTransactionsDto(await this.billingService.getHistory(userId, query));
  }

  @Get('/billing/transactions/for-usage/:usageId')
  @Auth()
  @ApiOperation({
    summary: 'Find the current user’s billing transaction for a usage session',
    operationId: 'getUsageBillingTransaction',
  })
  @ApiResponse({
    status: 200,
    description: 'The related transaction ID, or null when no owned transaction exists.',
    type: UsageTransactionDto,
  })
  async getUsageBillingTransaction(
    @Param('usageId', ParseIntPipe) usageId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<UsageTransactionDto> {
    return { transactionId: await this.billingService.getTransactionIdForUsage(usageId, request.user.id) };
  }

  @Get('/billing/usages/:usageId/running-part')
  @Auth()
  @ApiOperation({
    summary: 'Get how the running part of a usage session will be billed',
    description:
      'For estimating the bill of a session that continues after a project switch. Available to the owner of the session, billing managers and resource managers.',
    operationId: 'getRunningPartBilling',
  })
  @ApiResponse({ status: 200, description: 'The figures the part will be billed with.', type: RunningPartBillingDto })
  @ApiResponse({ status: 404, description: 'No such running usage session, or not one you may see' })
  async getRunningPartBilling(
    @Param('usageId', ParseIntPipe) usageId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<RunningPartBillingDto> {
    // Somebody else's session is answered like a missing one, so the answer does not tell which usages run.
    const notFound = () => new NotFoundException('No running usage session found');
    const part = await this.billingService.getRunningPartBilling(usageId);
    if (!part) throw notFound();
    const { userId, ...billing } = part;
    const { user } = request;
    if (userId !== user.id && !user.effectivePermissions?.has('billing.manage') && !isResourceManager(user)) {
      throw notFound();
    }
    return billing;
  }

  @Get('/users/:userId/billing/transactions/:transactionId')
  @Auth()
  @ApiOperation({ summary: 'Get a billing transaction for a user', operationId: 'getBillingTransaction' })
  @ApiResponse({
    status: 200,
    description: 'The billing transaction for the user, or null when the user has no transaction with this ID.',
    type: BillingTransactionDto,
  })
  async getBillingTransaction(
    @Param('userId', ParseIntPipe) userId: number,
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<BillingTransactionDto> {
    if (userId !== request.user.id && !request.user.effectivePermissions?.has('billing.manage')) {
      throw new ForbiddenException('You are not allowed to get the billing transactions for this user.');
    }

    const transaction = await this.billingService.getTransaction(transactionId, userId);
    if (!transaction) {
      return transaction as null;
    }
    const refundableAmount = await this.billingService.getRefundableAmount(transaction);
    return toBillingTransactionDto({ ...transaction, refundableAmount });
  }

  @Post('/users/:userId/billing/transactions')
  @ApiOperation({ summary: 'Top up or charge the billing balance for a user', operationId: 'createManualTransaction' })
  @ApiResponse({ status: 200, description: 'The billing balance for the user has been topped up.', type: Number })
  @Auth('billing.manage')
  async createManualTransaction(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request: AuthenticatedRequest,
    @Body() body: ModifyBalanceDto,
  ): Promise<BillingTransactionDto> {
    return toBillingTransactionDto(
      await this.billingService.createManualTransaction(userId, request.user.id, body.amount),
    );
  }

  @Post('/billing/transactions/:transactionId/refund')
  @Auth('billing.manage')
  @ApiOperation({
    summary: 'Refund a billing transaction',
    description:
      'Only completed transactions can be refunded, and at most the amount not yet refunded: see refundableAmount of getBillingTransaction.',
    operationId: 'refundTransaction',
  })
  @ApiResponse({ status: 200, description: 'The billing transaction has been refunded.', type: BillingTransactionDto })
  async refundTransaction(
    @Request() request: AuthenticatedRequest,
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Body() data: RefundTransactionDto,
  ): Promise<BillingTransactionDto> {
    const refund = await this.billingService.refundTransaction(request.user.id, transactionId, data);
    return refund ? toBillingTransactionDto(refund) : (refund as null);
  }

  @Post('/billing/sumup/configuration/api-key')
  @Auth('billing.manage')
  @ApiOperation({
    summary: 'Set the SumUp configuration',
    operationId: 'setSumUpApiKey',
  })
  @ApiResponse({ status: 200, description: 'The SumUp apiKey has been set.', type: String, example: 'OK' })
  @NotAnMcpTool('Secret management: stores a payment provider API key')
  async setSumUpApiKey(@Body() body: SetSumUpApiKeyDto): Promise<string> {
    await this.sumUpService.setApiKey(body.apiKey);
    return 'OK';
  }

  @Get('/billing/sumup/configuration')
  @Auth()
  @ApiOperation({
    summary: 'Get the SumUp configuration',
    operationId: 'getSumUpConfiguration',
  })
  @ApiResponse({ status: 200, description: 'The current SumUp configuration.', type: SumUpConfigurationDto })
  async getSumUpConfiguration(): Promise<SumUpConfigurationDto> {
    return { enabled: await this.sumUpService.getIsEnabled() };
  }

  @Get('/billing/sumup/readers')
  @Auth()
  @ApiOperation({
    summary: 'Get the linked SumUp readers',
    operationId: 'getSumUpReaders',
  })
  @ApiResponse({ status: 200, description: 'The linked SumUp readers.', type: SumUpReaderDto, isArray: true })
  async getSumUpReaders(): Promise<SumUpReaderDto[]> {
    return await this.sumUpService.getReaders();
  }

  @Post('/billing/sumup/readers/pair')
  @Auth('billing.manage')
  @ApiOperation({
    summary: 'Pair a SumUp reader',
    operationId: 'pairSumUpReader',
  })
  @ApiResponse({ status: 200, description: 'The created SumUp reader.', type: SumUpReaderDto })
  async pairSumUpReader(@Body() body: PairSumUpReaderDto): Promise<SumUpReaderDto> {
    return await this.sumUpService.pairReader(body.pairingCode, body.name);
  }

  @Delete('/billing/sumup/readers/:readerId')
  @Auth('billing.manage')
  @ApiOperation({
    summary: 'Remove a SumUp reader',
    operationId: 'removeSumUpReader',
  })
  async removeSumUpReader(@Param('readerId') readerId: string): Promise<void> {
    return await this.sumUpService.removeReader(readerId);
  }

  @Post('/billing/top-up/sumup')
  @Auth()
  @ApiOperation({
    summary: 'Top up using a SumUp reader',
    operationId: 'topUpWithSumUpReader',
  })
  @ApiResponse({
    status: 200,
    description: 'The billing transaction for the user has been topped up.',
    type: BillingTransactionDto,
  })
  async topUpWithSumUpReader(
    @Body() body: SumupTopUpDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<BillingTransactionDto> {
    return toBillingTransactionDto(
      await this.sumUpService.topUpWithReader(request.user.id, body.readerId, body.amount),
    );
  }

  @AllowCrossSiteWrite()
  @Post('/billing/top-up/sumup/callback')
  @ApiOperation({
    summary: 'Callback from SumUp',
    operationId: 'sumUpTopUpCallback',
  })
  async sumUpTopUpCallback(@Body() data: SumupTransactionCallbackDto): Promise<{ message: string }> {
    this.logger.debug('Received SumUp callback', { data });
    await this.sumUpService.handleTransactionCallback(data);

    return { message: 'OK' };
  }
}
