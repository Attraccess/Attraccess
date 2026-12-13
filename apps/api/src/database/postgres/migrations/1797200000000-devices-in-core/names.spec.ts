import { commandWord, cut, shortText, uniqueName, withoutTexts } from './names';

describe('names of the migration', () => {
  it('never keep half of an emoji, which PostgreSQL refuses', () => {
    expect(cut('ab😀', 3)).toBe('ab');
    expect(cut('ab😀', 4)).toBe('ab😀');
    const words = 'some words '.repeat(6).slice(0, 58);
    expect(shortText(`${words}😀 and more`, 60)).toBe(`${words}…`);
    expect(uniqueName(`${'x'.repeat(199)}😀`, new Set())).toBe('x'.repeat(199));
  });

  it.each([
    ['api.telegram.org/bot123:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw/sendMessage', 'api.telegram.org/…/sendMessage'],
    ['hooks.slack.com/services/T00/B00/XbQzjTkLmNpRsTuVwXyZaBcD', 'hooks.slack.com/services/T00/B00/…'],
    ['hub/api/webhook/550e8400-e29b-41d4-a716-446655440000', 'hub/api/webhook/…'],
    ['h/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N/x', 'h/…/x'],
    ['h/x?token=83b7780291a6ceffbe0bd049104df&a=1', 'h/x?token=…&a=1'],
    ['proxy/http://me:pw@host/x', 'proxy/http://…@host/x'],
    ['me:p@ss@host/x', '…@host/x'],
    [
      '{{lookup codes "geheim"}}/{{mapValue user.id "{\\"1\\":\\"geheim\\"}"}}/on',
      '{lookup codes …}/{mapValue user.id …}/on',
    ],
  ])('show no token and no login: %s', (text, shown) => {
    expect(shortText(text, 200)).toBe(shown);
  });

  it.each([
    'zigbee2mqtt/0x00158d0001abcdef/set',
    'shellyplus1pm-441793a3b5c8/rpc',
    'raspberrypi4-workshop-2.internal.example.org:8080/relay/0',
    'workshop/laser-cutter_2/+/temperature/#',
    '{user.username}/10.0.0.5/x',
  ])('keep what is no token: %s', (text) => {
    expect(shortText(text, 200)).toBe(text);
  });

  it('are read in reasonable time', () => {
    const started = Date.now();
    for (const text of ['a'.repeat(9_000), 'a-'.repeat(4_500), '@'.repeat(9_000), '"\\'.repeat(4_500)])
      shortText(text, 60);
    expect(withoutTexts(`x ${'"\\'.repeat(4_500)}`)).toContain('x ');
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('hold a message only when it is a common command', () => {
    expect(['ON', ' off\n', 'Toggle', '1'].map(commandWord)).toEqual(['ON', 'off', 'Toggle', '1']);
    expect(['{"password":"hunter2"}', 'hunter2', '1234', 'on hunter2', '{{payload}}', ''].map(commandWord)).toEqual(
      Array(6).fill(null),
    );
  });
});
