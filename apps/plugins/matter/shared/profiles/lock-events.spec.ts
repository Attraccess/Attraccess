// Door lock events decoded for flows: stable keys in place of the wire's numbers, and nothing that was not asked for.
import { localized, LOCK_EVENT_DEFINITIONS } from './index';
import { decodeLockEvent, lockEventById, lockEventOf, lockEventRef } from './lock-events';

const decode = (eventId: number, data: Record<string, unknown> | null) => {
  const definition = lockEventById(eventId);
  return definition && decodeLockEvent(definition, data);
};

describe('door lock events', () => {
  it('decodes each event', () => {
    expect(decode(0, { alarmCode: 4 })).toEqual({ alarm: 'wrongCodeEntryLimit' });
    expect(decode(1, { doorState: 1 })).toEqual({ doorState: 'closed' });
    expect(decode(2, { lockOperationType: 0, operationSource: 8, userIndex: 2, fabricIndex: 1 })).toEqual({
      operationType: 'lock',
      operationSource: 'rfid',
      userIndex: 2,
      fabricIndex: 1,
    });
    expect(decode(4, { lockDataType: 6, dataOperationType: 2, operationSource: 7, userIndex: 1 })).toEqual({
      dataType: 'pin',
      dataOperation: 'modify',
      operationSource: 'remote',
      userIndex: 1,
      fabricIndex: null,
    });
    expect(lockEventById(99)).toBeNull();
  });

  it('gives null for what the device left out or a number without a name', () => {
    expect(decode(0, null)).toEqual({ alarm: null });
    expect(decode(0, { alarmCode: 99 })).toEqual({ alarm: null });
  });

  it('never passes on a credential', () => {
    const data = { lockOperationType: 1, credentials: [{ credentialIndex: 1 }], pinCode: '1234' };
    expect(Object.keys(decode(2, data) ?? {})).toEqual([
      'operationType',
      'operationSource',
      'userIndex',
      'fabricIndex',
    ]);
  });

  it('names every event and filter choice in both languages', () => {
    for (const definition of LOCK_EVENT_DEFINITIONS) {
      expect(lockEventOf(lockEventRef(definition))).toBe(definition);
      const keys = [definition.labelKey, ...(definition.filter?.options.map(definition.filter.optionKey) ?? [])];
      for (const key of keys) {
        const text = localized(key);
        expect(text.title).not.toBe(key);
        expect(text.translations.de.title).toBeTruthy();
      }
    }
  });
});
