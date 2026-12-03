import { IntersectionType } from '@nestjs/swagger';
import { BILLING_TRANSACTION_SORT_FIELDS } from '@attraccess/application-models';
import { PaginationOptionsDto, SortOptionsDto } from '../../types/request';

/** A page of a user's billing transactions, newest first unless sorted. */
export class ListBillingTransactionsQueryDto extends IntersectionType(
  PaginationOptionsDto,
  SortOptionsDto(BILLING_TRANSACTION_SORT_FIELDS, 'BillingTransactionSortField'),
) {}
