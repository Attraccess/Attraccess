import { finishSchema } from './schemas';

describe('finishSchema', () => {
  it('counts each name in UTF-8 bytes, after trimming, as Matter does', () => {
    expect(finishSchema.safeParse({ label: ` ${'ü'.repeat(16)} ` }).success).toBe(true);
    expect(finishSchema.safeParse({ label: 'ü'.repeat(17) }).success).toBe(false);
    expect(
      finishSchema.safeParse({ endpoints: [{ endpointId: 2, label: 'Küchentür Werkstatt Erdgeschoß' }] }).success,
    ).toBe(false);
    expect(finishSchema.safeParse({ endpoints: [{ endpointId: 2, label: 'Küchentür Werkstatt' }] }).success).toBe(true);
  });
});
