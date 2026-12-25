// The screens of the reader tile. They show what `onAction` decided; nothing here checks rights.
import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { PrinterRights } from '../control/access.service';
import type { PrinterSnapshot } from '../drivers/contract';
import type { StoredPlate } from '../files/file.service';
import type { FileRow } from '../storage';
import { duration, stateText, text, type Lang } from './texts';

export const FILES_PER_PAGE = 4;

const button = (
  id: string,
  label: string,
  variant: ReaderUiButtonNode['variant'] = 'secondary',
  extra: Partial<ReaderUiButtonNode> = {},
): ReaderUiButtonNode => ({ t: 'button', id, text: label.slice(0, 48), variant, ...extra });

const line = (value: string, style?: 'small' | 'large' | 'title'): ReaderUiNode => ({
  t: 'text',
  text: value.slice(0, 160),
  ...(style ? { style } : {}),
});

const column = (nodes: ReaderUiNode[]): ReaderUiNode => ({ t: 'col', gap: 8, c: nodes });

export function mainScreen(
  lang: Lang,
  name: string,
  snapshot: PrinterSnapshot,
  rights: PrinterRights,
  notice: string | null,
): ReaderUiScreen {
  const { state, online, progress, remainingSeconds, temperatures, capabilities } = snapshot;
  const busy = online && (state === 'printing' || state === 'paused' || state === 'preparing');
  const nodes: ReaderUiNode[] = [line(stateText(lang, state, online), 'large')];
  if (notice) nodes.push(line(notice));
  if (busy && progress !== null) {
    nodes.push({ t: 'progress', value: progress } as ReaderUiNode);
    const left = remainingSeconds === null ? '' : ` · ${text(lang, 'timeLeft', { t: duration(remainingSeconds) })}`;
    nodes.push(line(`${progress} %${left}`));
  }
  if (online) {
    const temps = [
      temperatures.nozzle === null ? null : text(lang, 'nozzle', { a: Math.round(temperatures.nozzle) }),
      temperatures.bed === null ? null : text(lang, 'bed', { a: Math.round(temperatures.bed) }),
    ].filter(Boolean);
    if (temps.length) nodes.push(line(temps.join(' · '), 'small'));
  }
  const controls: ReaderUiButtonNode[] = [];
  if (online && snapshot.controllable) {
    if (state === 'printing' && rights.cancel && capabilities.has('pause'))
      controls.push(button('pause', text(lang, 'pause')));
    if (state === 'paused' && rights.control && capabilities.has('pause'))
      controls.push(button('resume', text(lang, 'resume'), 'primary'));
    if (busy && rights.cancel && capabilities.has('cancel'))
      controls.push(button('ask-cancel', text(lang, 'cancel'), 'danger'));
    if (rights.control && capabilities.has('light') && snapshot.light !== null)
      controls.push(button('light', text(lang, snapshot.light ? 'lightOff' : 'lightOn')));
  }
  if (controls.length) nodes.push({ t: 'row', gap: 8, c: controls });
  const actions = rights.start && !busy ? [button('files', text(lang, 'printMine'), 'primary')] : undefined;
  return { key: 'main', title: name.slice(0, 40), body: column(nodes), actions };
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
    ? shown.map((file) => button('file', file.name, 'secondary', { value: file.id, chevron: true }))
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

export function fileScreen(lang: Lang, file: FileRow, needsWeb: boolean, bedConfirmed: boolean): ReaderUiScreen {
  const plate = (file.plates as StoredPlate[])[0];
  const estimate =
    plate?.durationSeconds && plate.grams
      ? text(lang, 'estimate', { t: duration(plate.durationSeconds), g: Math.round(plate.grams) })
      : text(lang, 'unknown');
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
    state: { fileId: file.id, bed: bedConfirmed },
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
