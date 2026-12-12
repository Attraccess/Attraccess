import { ResourceType } from '@attraccess/application-models';
import {
  MAX_READER_PRICE_ROWS,
  readerListPrice,
  readerPriceTable,
  ReaderPricesService,
  type MachinePrices,
} from './reader-prices.service';

const EUR = { currency: 'EUR', minorUnit: 2 };
const prices = (overrides: Partial<MachinePrices> = {}): MachinePrices => ({
  perUsage: 0,
  perMinute: 0,
  perOperatingMinute: 0,
  meters: [],
  items: [],
  ...overrides,
});

describe('reader prices', () => {
  it('puts every part that costs something into the short price', () => {
    const all = prices({
      perUsage: 100,
      perMinute: 25,
      perOperatingMinute: 10,
      meters: [{ name: 'Strom', creditsPerUnit: 35 }],
      items: [{ name: 'Absaugung', credits: 50 }],
    });

    expect(readerListPrice(all, EUR, 50)).toEqual({
      use: '1,00 EUR',
      min: '0,25 EUR',
      op: '0,10 EUR',
      meter: true,
      items: true,
      factor: 50,
    });
    expect(readerListPrice(prices({ perUsage: 100 }), EUR, 100)).toEqual({ use: '1,00 EUR' });
  });

  it('uses the minor units of the currency', () => {
    const money = (minorUnit: number) =>
      readerListPrice(prices({ perUsage: 1500 }), { currency: 'XXX', minorUnit }, null).use;

    expect([money(0), money(2), money(3)]).toEqual(['1.500 XXX', '15,00 XXX', '1,500 XXX']);
  });

  it('keeps the largest price table below the 4096 byte buffer of the reader and says what is left out', () => {
    const table = readerPriceTable(
      prices({
        perUsage: 999_999_999,
        perMinute: 999_999_999,
        meters: Array.from({ length: 15 }, (_, i) => ({ name: `Zähler ${i} ${'ä'.repeat(80)}`, creditsPerUnit: 99 })),
        items: Array.from({ length: 15 }, (_, i) => ({ name: `Posten ${i} ${'x'.repeat(80)}`, credits: 99_999 })),
      }),
      EUR,
      50,
    );

    expect(table.rows).toHaveLength(MAX_READER_PRICE_ROWS);
    expect(table.omitted).toBe(32 - MAX_READER_PRICE_ROWS);
    expect(Buffer.byteLength(JSON.stringify(table))).toBeLessThan(3500);
  });

  it('reads configuration, meters and flow items, and leaves out doors and free machines', async () => {
    const billing = {
      getResourceBillingConfiguration: jest.fn(async (id: number) => ({
        creditsPerUsage: id === 1 ? 100 : 0,
        creditsPerMinute: 0,
        creditsPerOperatingMinute: 0,
      })),
    };
    const meterPrices = { list: jest.fn(async () => [{ name: 'Teile', creditsPerUnit: 0 }]) };
    const flows = {
      getNodesForResources: jest.fn(
        async () =>
          new Map([
            [2, []],
            [1, [{ data: { name: 'Absaugung', unitPrice: 25, quantity: 2 } }]],
          ]),
      ),
    };
    const service = new ReaderPricesService(billing as never, meterPrices as never, flows as never);

    const result = await service.pricesOf([
      { id: 1, type: ResourceType.Machine },
      { id: 2, type: ResourceType.Machine },
      { id: 3, type: ResourceType.Door },
    ]);

    expect([...result.keys()]).toEqual([1]);
    expect(result.get(1)).toMatchObject({ perUsage: 100, meters: [], items: [{ name: 'Absaugung', credits: 50 }] });
    expect(billing.getResourceBillingConfiguration).not.toHaveBeenCalledWith(3);
  });
});
