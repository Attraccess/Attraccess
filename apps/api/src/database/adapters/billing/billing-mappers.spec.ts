import type { BillingTransaction } from '@attraccess/database-entities';
import { toUsageReceipt } from './billing-mappers';

function transactionOf(dateTimeLocale: string | null | undefined): BillingTransaction {
  return {
    id: 7,
    userId: 4,
    amount: 14,
    items: [],
    user: { id: 4, username: 'qaus', email: 'qaus@qa.local', locale: 'en', dateTimeLocale, creditBalance: 100 },
    resourceUsage: {
      startTime: new Date('2026-12-18T11:38:44Z'),
      endTime: new Date('2026-12-18T12:05:00Z'),
      billingFactor: 100,
      resource: { id: 1, name: 'Laser' },
    },
  } as unknown as BillingTransaction;
}

describe('toUsageReceipt', () => {
  it('hands the date and time formatting locale of the receipt recipient to the email', () => {
    expect(toUsageReceipt(transactionOf('en-US')).recipient?.dateTimeLocale).toBe('en-US');
  });

  it('maps a missing locale to null, so the email language decides', () => {
    expect(toUsageReceipt(transactionOf(undefined)).recipient?.dateTimeLocale).toBeNull();
    expect(toUsageReceipt(transactionOf(null)).recipient?.dateTimeLocale).toBeNull();
  });
});
