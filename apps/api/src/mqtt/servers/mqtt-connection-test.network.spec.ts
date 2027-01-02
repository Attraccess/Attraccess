import { bareHost } from './mqtt-connection-test.network';

describe('bareHost', () => {
  it('takes the brackets off an IPv6 address only', () => {
    expect(bareHost('[::1]')).toBe('::1');
    expect(bareHost('::1')).toBe('::1');
    expect(bareHost('broker.example')).toBe('broker.example');
  });
});
