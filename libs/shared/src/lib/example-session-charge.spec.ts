import { applyBillingFactor } from './currency';
import { exampleSessionCharge, type ExampleSessionChargeInput } from './example-session-charge';

const base: ExampleSessionChargeInput = {
  perUse: 100,
  perMinute: 20,
  perOperatingMinute: 10,
  items: [],
  sessionMinutes: 10,
  operatingMinutes: 5,
  billingFactor: 100,
};
// 100 + 20 * 10 + 10 * 5
const gross = 350;

describe('exampleSessionCharge', () => {
  it('charges the gross at a factor of 100', () => {
    expect(exampleSessionCharge(base)).toEqual({ gross, discount: 0, amount: gross });
  });

  it('halves the amount at 50', () => {
    expect(exampleSessionCharge({ ...base, billingFactor: 50 })).toEqual({ gross, discount: 175, amount: 175 });
  });

  it('rounds on the half like applyBillingFactor', () => {
    const input = { ...base, perUse: 3, perMinute: 0, perOperatingMinute: 0, billingFactor: 50 };
    const result = exampleSessionCharge(input);
    // The discount of 1.5 rounds up to 2, so 1 is charged.
    expect(result).toEqual({ gross: 3, discount: 2, amount: 1 });
    expect(result).toEqual({ gross: 3, ...applyBillingFactor(BigInt(3), 50) });
  });

  it('charges nothing at 0', () => {
    expect(exampleSessionCharge({ ...base, billingFactor: 0 })?.amount).toBe(0);
  });

  it('charges more above 100', () => {
    expect(exampleSessionCharge({ ...base, billingFactor: 150 })).toEqual({ gross, discount: -175, amount: 525 });
  });

  it('handles a decimal factor', () => {
    const result = exampleSessionCharge({ ...base, billingFactor: 33.5 });
    expect(result?.amount).toBe(applyBillingFactor(BigInt(gross), 33.5).amount);
    expect(result?.amount).toBe(117);
    // A discount of 66.5 rounds up to 67, so 33 is charged (rounding the amount instead would charge 34).
    const onePrice = { ...base, perUse: 100, perMinute: 0, perOperatingMinute: 0, billingFactor: 33.5 };
    expect(exampleSessionCharge(onePrice)).toEqual({ gross: 100, discount: 67, amount: 33 });
  });

  it('adds items, including a negative one', () => {
    const result = exampleSessionCharge({
      ...base,
      items: [
        { unitPrice: 50, quantity: 2 },
        { unitPrice: -30, quantity: 1 },
      ],
    });
    expect(result?.gross).toBe(gross + 70);
    const factored = exampleSessionCharge({
      ...base,
      perUse: 0,
      perMinute: 0,
      perOperatingMinute: 0,
      billingFactor: 50,
      items: [{ unitPrice: -31, quantity: 1 }],
    });
    expect(factored).toEqual({ gross: -31, ...applyBillingFactor(BigInt(-31), 50) });
  });

  it('rounds started minutes up and never below 0', () => {
    const one = exampleSessionCharge({ ...base, perUse: 0, sessionMinutes: 0.1, operatingMinutes: 0 });
    expect(one?.gross).toBe(20);
    expect(exampleSessionCharge({ ...base, perUse: 0, sessionMinutes: 0, operatingMinutes: 0 })?.gross).toBe(0);
    expect(exampleSessionCharge({ ...base, perUse: 0, sessionMinutes: -3, operatingMinutes: -1 })?.gross).toBe(0);
    expect(exampleSessionCharge({ ...base, perUse: 0, sessionMinutes: NaN, operatingMinutes: Infinity })?.gross).toBe(
      0,
    );
  });

  it('leaves out items the flow would refuse to bill', () => {
    const items = [
      { unitPrice: 50, quantity: 1.5 },
      { unitPrice: 0.5, quantity: 1 },
      { unitPrice: 50, quantity: 0 },
      { unitPrice: 50, quantity: -1 },
      { unitPrice: 7, quantity: 2 },
    ];
    expect(exampleSessionCharge({ ...base, items })?.gross).toBe(gross + 14);
  });

  it('is null instead of throwing when the charge is past the billing range', () => {
    expect(exampleSessionCharge({ ...base, sessionMinutes: 1e15 })).toBeNull();
  });
});
