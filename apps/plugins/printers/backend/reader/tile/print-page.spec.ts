import type { ReaderUiCanvasBox } from '@attraccess/plugins-backend-sdk';
import type { MachineView } from '../../api/views';
import { printPage } from './print-page';
import { printing, sample } from './samples.test-utils';

const COMBINATIONS = 2 ** 4;
const rightsOf = (index: number): MachineView['rights'] => ({
  ...sample().rights,
  hasSession: !!(index & 1),
  control: !!(index & 2),
  cancel: !!(index & 4),
  start: !!(index & 8),
});

const textsOf = (view: MachineView): ReaderUiCanvasBox[] =>
  printPage({ lang: 'en', view, state: {} }).filter(
    (shape): shape is ReaderUiCanvasBox => 'box' in shape && 'text' in shape && !!shape.text,
  );

function overlap({ box: [ax, ay, aw, ah] }: ReaderUiCanvasBox, { box: [bx, by, bw, bh] }: ReaderUiCanvasBox): boolean {
  return ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
}

describe('the print page on a reader', () => {
  it.each<[string, MachineView]>([
    ['printing', printing()],
    ['paused', { ...printing(), state: 'paused' }],
    ['ready', sample()],
    ['waiting for a start', sample({ starting: 'unconfirmed' })],
  ])('writes nothing over anything else while %s, whatever the person may do', (_, view) => {
    for (let index = 0; index < COMBINATIONS; index++) {
      const texts = textsOf({ ...view, rights: rightsOf(index) });
      const hits = texts.flatMap((one, at) => texts.slice(at + 1).filter((other) => overlap(one, other)));
      expect({ index, hits }).toEqual({ index, hits: [] });
    }
  });

  it('tells a start that was not confirmed from one that is being sent', () => {
    const texts = (starting: MachineView['starting']) =>
      textsOf(sample({ starting }))
        .map(({ text }) => text)
        .join(' ');
    expect(texts('sending')).toContain('Sending to the printer...');
    expect(texts('unconfirmed')).toContain('The printer did not confirm the start. Look at the printer.');
    expect(texts('unconfirmed')).not.toContain('Sending');
  });

  it('says why there are no buttons', () => {
    const rights = { ...sample().rights, hasSession: false, control: false, cancel: false, start: false };
    expect(textsOf({ ...printing(), rights }).map(({ text }) => text)).toContain(
      'Start a session on this resource to use the printer.',
    );
  });

  it.each([true, false])('tells why a running print of somebody else has no buttons (may start: %s)', (start) => {
    const rights = { ...sample().rights, hasSession: true, control: false, cancel: false, start };
    const sentence = 'You cannot pause or cancel this print.';
    expect(textsOf({ ...printing(), rights }).map(({ text }) => text)).toContain(sentence);
    expect(textsOf(sample({ rights })).map(({ text }) => text)).not.toContain(sentence);
  });
});
