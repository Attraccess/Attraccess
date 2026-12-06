import { labelSchema } from './schemas';

describe('labelSchema', () => {
  it('counts the NodeLabel limit in UTF-8 bytes, after trimming, as Matter does', () => {
    expect(labelSchema.parse({ label: `  ${'x'.repeat(32)}  ` })).toEqual({ endpointId: 0, label: 'x'.repeat(32) });
    expect(labelSchema.safeParse({ label: 'ü'.repeat(16) }).success).toBe(true);
    // 30 characters, 33 bytes: a device refuses it with CONSTRAINT_ERROR.
    const refused = labelSchema.safeParse({ label: 'Küchentür Werkstatt Erdgeschoß' });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0].message).toContain('32 bytes');
    expect(labelSchema.parse({ label: '' })).toEqual({ endpointId: 0, label: '' });
  });
});
