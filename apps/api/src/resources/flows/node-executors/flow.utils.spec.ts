import { heartbeatKey } from './flow.utils';

describe('flow.utils', () => {
  describe('heartbeatKey', () => {
    it('joins resourceId and identifier with a "::" separator', () => {
      expect(heartbeatKey(1, 'abc')).toBe('1::abc');
    });
  });
});
