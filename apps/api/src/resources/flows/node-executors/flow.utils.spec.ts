import { heartbeatKey } from './flow.utils';

describe('flow.utils', () => {
  describe('heartbeatKey', () => {
    it('joins resourceId and identifier with a "::" separator', () => {
      expect(heartbeatKey(1, 'abc')).toBe('1::abc');
    });

    it('coerces the numeric resourceId into the string', () => {
      expect(heartbeatKey(42, 'reader-01')).toBe('42::reader-01');
    });

    it('handles an empty identifier', () => {
      expect(heartbeatKey(7, '')).toBe('7::');
    });
  });
});
