// The screens of the reader tile. They show what `onAction` decided; nothing here checks rights.
import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { PrinterRights } from '../control/access.service';
import type { startState } from '../control/starting';
import { isActive, type PrinterSnapshot } from '../drivers/contract';
import { platesOf } from '../files/plates-of';
import type { FileRow, PrinterRow } from '../storage';
import { duration, LINE_LENGTH, stateText, text, type Lang } from './texts';

export const FILES_PER_PAGE = 4;

const button = (
  id: string,
  label: string,
  variant: ReaderUiButtonNode['variant'] = 'secondary',
  extra: Partial<ReaderUiButtonNode> = {},
): ReaderUiButtonNode => ({ t: 'button', id, text: label.slice(0, 48), variant, ...extra });

/** Readers cut at 48 characters; names often differ only at their end, so the middle goes. */
const shortName = (name: string) => (name.length <= 48 ? name : `${name.slice(0, 29)}...${name.slice(-16)}`);

const line = (value: string, style?: 'small' | 'large' | 'title'): ReaderUiNode => ({
  t: 'text',
  text: value.slice(0, LINE_LENGTH),
  ...(style ? { style } : {}),
});

const column = (nodes: ReaderUiNode[]): ReaderUiNode => ({ t: 'col', gap: 8, c: nodes });

function temperatureLine(lang: Lang, { nozzle, bed }: PrinterSnapshot['temperatures']): ReaderUiNode[] {
  const temps = [
    nozzle === null ? null : text(lang, 'nozzle', { a: Math.round(nozzle) }),
    bed === null ? null : text(lang, 'bed', { a: Math.round(bed) }),
  ].filter(Boolean);
  return temps.length ? [line(temps.join(' · '), 'small')] : [];
}

function progressNodes(lang: Lang, progress: number, remainingSeconds: number | null): ReaderUiNode[] {
  const left = remainingSeconds === null ? '' : ` · ${text(lang, 'timeLeft', { t: duration(remainingSeconds) })}`;
  return [{ t: 'progress', value: progress } as ReaderUiNode, line(`${progress} %${left}`)];
}

function controlButtons(lang: Lang, snapshot: PrinterSnapshot, rights: PrinterRights, busy: boolean) {
  const { state, capabilities } = snapshot;
  const pausable = capabilities.has('pause');
  const controls: ReaderUiButtonNode[] = [];
  if (state === 'printing' && rights.cancel && pausable) controls.push(button('pause', text(lang, 'pause')));
  if (state === 'paused' && rights.control && pausable)
    controls.push(button('resume', text(lang, 'resume'), 'primary'));
  if (busy && rights.cancel && capabilities.has('cancel'))
    controls.push(button('ask-cancel', text(lang, 'cancel'), 'danger'));
  if (rights.control && capabilities.has('light') && snapshot.light !== null)
    controls.push(button('light', text(lang, snapshot.light ? 'lightOff' : 'lightOn')));
  return controls;
}

/** Why the person can do nothing here at the moment; null when there is nothing to add. */
function whyNothing(lang: Lang, snapshot: PrinterSnapshot, rights: PrinterRights): string | null {
  if (!snapshot.online) return null;
  if (!snapshot.controllable) return text(lang, 'statusOnly');
  if (rights.control || rights.start) return null;
  if (!rights.sessionHelps && !rights.manager) return text(lang, 'membersMayNot');
  return rights.hasSession || !rights.mayStartSession ? null : text(lang, 'needsSession');
}

export function mainScreen(
  lang: Lang,
  printer: Pick<PrinterRow, 'name'>,
  snapshot: PrinterSnapshot,
  rights: PrinterRights,
  { notice, starting }: { notice: string | null; starting: ReturnType<typeof startState> },
): ReaderUiScreen {
  const { state, online, progress, remainingSeconds } = snapshot;
  const busy = online && isActive(state);
  const sending = !!starting && !busy;
  const nodes: ReaderUiNode[] = [line(stateText(lang, state, online), 'large')];
  if (notice) nodes.push(line(notice));
  if (sending) nodes.push(line(text(lang, starting === 'unconfirmed' ? 'unconfirmed' : 'sending')));
  if (busy && progress !== null) nodes.push(...progressNodes(lang, progress, remainingSeconds));
  // As on the web: without a session a member sees the state, the progress and the time left.
  if (online && (rights.manager || rights.hasSession)) nodes.push(...temperatureLine(lang, snapshot.temperatures));
  const controls = online && snapshot.controllable ? controlButtons(lang, snapshot, rights, busy) : [];
  if (controls.length) nodes.push({ t: 'row', gap: 8, c: controls });
  const why = whyNothing(lang, snapshot, rights);
  if (why) nodes.push(line(why, 'small'));
  const startable =
    online && !busy && !sending && state !== 'error' && snapshot.controllable && snapshot.capabilities.has('start');
  const actions = rights.start && startable ? [button('files', text(lang, 'printMine'), 'primary')] : undefined;
  return { key: 'main', title: printer.name.slice(0, 40), body: column(nodes), actions };
}

export function cancelScreen(lang: Lang): ReaderUiScreen {
  return {
    key: 'cancel',
    title: text(lang, 'cancelTitle'),
    body: column([line(text(lang, 'cancelBody'))]),
    actions: [button('main', text(lang, 'keep')), button('cancel', text(lang, 'cancel'), 'danger')],
    back: 'action',
  };
}

export function filesScreen(lang: Lang, files: FileRow[], page: number): ReaderUiScreen {
  const pages = Math.max(1, Math.ceil(files.length / FILES_PER_PAGE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const shown = files.slice(current * FILES_PER_PAGE, (current + 1) * FILES_PER_PAGE);
  const nodes: ReaderUiNode[] = shown.length
    ? shown.map((file) => button('file', shortName(file.name), 'secondary', { value: file.id, chevron: true }))
    : [line(text(lang, 'noFiles'))];
  if (pages > 1)
    nodes.push({
      t: 'row',
      gap: 8,
      c: [
        button('page', text(lang, 'previous'), 'secondary', {
          value: Math.max(0, current - 1),
          disabled: current === 0,
        }),
        button('page', text(lang, 'next'), 'secondary', {
          value: Math.min(pages - 1, current + 1),
          disabled: current === pages - 1,
        }),
      ],
    });
  return {
    key: 'files',
    title: text(lang, 'myFiles'),
    body: column(nodes),
    back: 'action',
    state: { page: current },
  };
}

export function fileScreen(
  lang: Lang,
  file: FileRow,
  needsWeb: boolean,
  bedConfirmed: boolean,
  page: number,
): ReaderUiScreen {
  const [plate] = platesOf(file);
  const known = [
    plate?.durationSeconds ? duration(plate.durationSeconds) : null,
    plate?.grams ? `${Math.max(1, Math.round(plate.grams))} g` : null,
  ].filter(Boolean);
  const estimate = known.length ? text(lang, 'estimate', { v: known.join(', ') }) : text(lang, 'unknown');
  const nodes: ReaderUiNode[] = [line(file.name), line(estimate, 'small')];
  let actions: ReaderUiButtonNode[] = [];
  if (needsWeb) nodes.push(line(text(lang, 'needsWeb')));
  else if (bedConfirmed) actions = [button('start', text(lang, 'start'), 'primary')];
  else {
    nodes.push(line(text(lang, 'bedQuestion')));
    actions = [button('bed', text(lang, 'bedEmpty'), 'primary')];
  }
  return {
    key: 'file',
    title: text(lang, 'printMine'),
    body: column(nodes),
    actions,
    back: 'action',
    state: { fileId: file.id, bed: bedConfirmed, page },
  };
}

export function messageScreen(lang: Lang, message: string): ReaderUiScreen {
  return {
    key: 'message',
    title: text(lang, 'tile'),
    body: column([line(message)]),
    actions: [button('main', text(lang, 'status'), 'primary')],
    back: 'action',
  };
}
