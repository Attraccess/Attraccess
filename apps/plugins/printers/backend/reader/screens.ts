// The reader's screens beside the drawn tile: cancelling, choosing a file, a message. They show what `onAction` decided; nothing here checks rights.
import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import { platesOf } from '../files/plates-of';
import type { FileRow } from '../storage';
import { button, column, line, paged, shortName } from './nodes';
import { duration, text, type Lang } from './texts';

export const FILES_PER_PAGE = 4;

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
  const { shown, current, paging } = paged(lang, 'page', files, page, FILES_PER_PAGE);
  const nodes: ReaderUiNode[] = shown.length
    ? shown.map((file) => button('file', shortName(file.name), 'secondary', { value: file.id, chevron: true }))
    : [line(text(lang, 'noFiles'))];
  return {
    key: 'files',
    title: text(lang, 'myFiles'),
    body: column([...nodes, ...paging]),
    back: 'action',
    state: { page: current },
  };
}

/** What was answered on the way to starting a file. */
export interface FileState {
  fileId: number;
  /** The page of the list it was chosen on. */
  page: number;
  bed: boolean;
  /** The slot chosen per filament of the file so far; -1 where none is needed. */
  mapping?: number[];
}

export function fileScreen(
  lang: Lang,
  file: FileRow,
  needsWeb: boolean,
  { bed, page, mapping }: FileState,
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
  else if (bed) actions = [button('start', text(lang, 'start'), 'primary')];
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
    state: { fileId: file.id, bed, page, mapping } satisfies FileState,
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
