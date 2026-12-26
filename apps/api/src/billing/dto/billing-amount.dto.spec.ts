import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MAX_BILLING_AMOUNT } from '../billing-amount';
import { ModifyBalanceDto } from './modify-balance.dto';
import { RefundTransactionDto } from './refund-transaction.dto';
import { SumupTopUpDto } from './sumup/top-up.dto';

// The same conversion as the global ValidationPipe (main.bootstrap.ts), so numeric strings are converted as in the app.
async function amountErrorsFor(dto: new () => object, amount: unknown) {
  const errors = await validate(
    plainToInstance(dto, { amount, readerId: 'reader-1' }, { enableImplicitConversion: true }),
  );
  return errors.filter((error) => error.property === 'amount');
}

const OUT_OF_RANGE = [
  1.5,
  MAX_BILLING_AMOUNT + 1,
  -(MAX_BILLING_AMOUNT + 1),
  Number.MAX_SAFE_INTEGER + 2,
  1e20,
  Number.NaN,
  '1.5',
  'abc',
];

describe.each([
  { name: 'ModifyBalanceDto', dto: ModifyBalanceDto, valid: [-MAX_BILLING_AMOUNT, -1, 1, MAX_BILLING_AMOUNT] },
  { name: 'RefundTransactionDto', dto: RefundTransactionDto, valid: [1, MAX_BILLING_AMOUNT] },
  { name: 'SumupTopUpDto', dto: SumupTopUpDto, valid: [1, MAX_BILLING_AMOUNT] },
])('$name amount', ({ dto, valid }) => {
  it.each(valid)('accepts %p', async (amount) => {
    expect(await amountErrorsFor(dto, amount)).toHaveLength(0);
  });

  it.each(OUT_OF_RANGE)('rejects %p', async (amount) => {
    expect(await amountErrorsFor(dto, amount)).toHaveLength(1);
  });
});

it('rejects a manual transaction of 0', async () => {
  expect(await amountErrorsFor(ModifyBalanceDto, 0)).toHaveLength(1);
});

describe.each([
  ['RefundTransactionDto', RefundTransactionDto],
  ['SumupTopUpDto', SumupTopUpDto],
])('%s amount', (_name, dto) => {
  it.each([0, -1, -MAX_BILLING_AMOUNT])('rejects the non-positive amount %p', async (amount) => {
    expect(await amountErrorsFor(dto, amount)).toHaveLength(1);
  });
});
