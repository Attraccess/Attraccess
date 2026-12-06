import {
  MAX_MESSAGE_BYTES,
  MAX_STORAGE_CHANGES,
  MAX_STORAGE_CONTEXT_DEPTH,
  MAX_STORAGE_CONTEXT_LENGTH,
  MAX_STORAGE_MESSAGE_BYTES,
  WIRE_VERSION,
  buildError,
  storageChangeSchema,
  storageClientMessageSchema,
  storageResultSchemas,
  storageServerMessageSchema,
} from './index';

const id = '11111111-1111-4111-8111-111111111111';

describe('storage channel messages', () => {
  const request = (operation: unknown) =>
    storageServerMessageSchema.safeParse({ type: 'request', id: 1, request: operation }).success;
  const set = { type: 'set', context: ['controller', 'fabrics'], values: { fabrics: '[]' } };

  it('accepts every operation and change', () => {
    expect(request({ op: 'get', context: ['a'], key: 'k' })).toBe(true);
    expect(request({ op: 'keys', context: [] })).toBe(true);
    expect(request({ op: 'values', context: ['a'] })).toBe(true);
    expect(request({ op: 'contexts', context: ['a'] })).toBe(true);
    const changes = [set, { type: 'delete', context: ['a'], key: 'k' }, { type: 'clear', context: [] }];
    expect(request({ op: 'commit', changes })).toBe(true);
  });

  it('refuses dots, empty segments, too deep contexts and empty or oversized transactions', () => {
    expect(request({ op: 'get', context: ['a.b'], key: 'k' })).toBe(false);
    expect(request({ op: 'get', context: [''], key: 'k' })).toBe(false);
    expect(request({ op: 'get', context: ['a'], key: 'k.l' })).toBe(false);
    expect(request({ op: 'keys', context: Array(MAX_STORAGE_CONTEXT_DEPTH + 1).fill('a') })).toBe(false);
    // Each segment is valid, but joined with dots the context no longer fits the plugin's column.
    const segment = 'x'.repeat(127);
    const fits = Array(4).fill(segment); // 4 * 127 + 3 = 511
    expect(fits.join('.').length).toBeLessThanOrEqual(MAX_STORAGE_CONTEXT_LENGTH);
    expect(request({ op: 'keys', context: fits })).toBe(true);
    expect(request({ op: 'keys', context: [...fits, 'yy'] })).toBe(false);
    expect(storageChangeSchema.safeParse({ type: 'clear', context: Array(5).fill(segment) }).success).toBe(false);
    expect(request({ op: 'commit', changes: [] })).toBe(false);
    expect(request({ op: 'commit', changes: Array(MAX_STORAGE_CHANGES + 1).fill(set) })).toBe(false);
    expect(storageChangeSchema.safeParse({ ...set, values: { 'a.b': '1' } }).success).toBe(false);
    expect(storageChangeSchema.safeParse({ ...set, values: { a: 1 } }).success).toBe(false);
  });

  it('has a result shape per operation', () => {
    expect(storageResultSchemas.get.safeParse({ value: null }).success).toBe(true);
    expect(storageResultSchemas.get.safeParse({}).success).toBe(false);
    expect(storageResultSchemas.commit.safeParse({}).success).toBe(true);
    expect(storageResultSchemas.commit.safeParse({ value: null }).success).toBe(false);
  });

  it('knows attach, detach and the answers from the plugin, and the sidecar replies', () => {
    const client = (message: unknown) => storageClientMessageSchema.safeParse(message).success;
    expect(client({ type: 'attach', wireVersion: WIRE_VERSION })).toBe(true);
    expect(client({ type: 'attach', wireVersion: 2 })).toBe(false);
    expect(client({ type: 'detach' })).toBe(true);
    expect(client({ type: 'response', id: 1, result: {} })).toBe(true);
    expect(client({ type: 'failure', id: 1, message: 'x'.repeat(201) })).toBe(false);
    const fabric = { state: 'uninitialized', fabricId: null, rootCertFingerprint: null };
    expect(storageServerMessageSchema.safeParse({ type: 'attached', fabric }).success).toBe(true);
    expect(storageServerMessageSchema.safeParse({ type: 'detached' }).success).toBe(true);
    const error = { type: 'error', ...buildError('storage_owned', 'x', id) };
    expect(storageServerMessageSchema.safeParse(error).success).toBe(true);
    expect(MAX_STORAGE_MESSAGE_BYTES).toBeGreaterThan(MAX_MESSAGE_BYTES);
  });
});
