import {
  READER_UI_SCREEN_LIMITS,
  READER_UI_SYMBOLS,
  READER_UI_TONES,
  type ReaderUiSymbol,
  type ReaderUiTab,
  type ReaderUiTabs,
} from '@attraccess/plugins-backend-sdk';
import { tapId } from './reader-ui.canvas';
import { Reject, checkEnum, compact, sanitizeUiText } from './reader-ui.checks';

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Reject('invalid-shape');
  return value as Json;
}

function flag(value: unknown): true | undefined {
  if (value !== undefined && typeof value !== 'boolean') throw new Reject('invalid-shape');
  return value === true ? true : undefined;
}

/** "Available" or "In use" would be the word of the host; a printer that is "Ready" is not that. */
function label(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length === 0) throw new Reject('invalid-shape');
  const clean = sanitizeUiText(value);
  if (Array.from(clean).length > max) throw new Reject('text-too-long');
  return clean;
}

const symbol = (value: unknown) => checkEnum(value, READER_UI_SYMBOLS, false) as ReaderUiSymbol;

function tabOf(raw: unknown): ReaderUiTab {
  const tab = record(raw);
  return compact({
    id: tapId(tab['id']),
    text: label(tab['text'], READER_UI_SCREEN_LIMITS.maxTabChars),
    symbol: symbol(tab['symbol']),
    selected: flag(tab['selected']),
    attention: flag(tab['attention']),
  });
}

/** Checks and sanitizes the frame of a screen with tabs; null when it has none. Throws {@link Reject}. */
export function tabsOf(raw: Json): ReaderUiTabs | null {
  const { tabs, status, headerButton } = raw;
  if (tabs === undefined) return null;
  if (!Array.isArray(tabs) || tabs.length === 0) throw new Reject('invalid-shape');
  if (tabs.length > READER_UI_SCREEN_LIMITS.maxTabs) throw new Reject('too-many-nodes');
  const chip = status === undefined ? undefined : record(status);
  const button = headerButton === undefined ? undefined : record(headerButton);
  return compact({
    tabs: tabs.map(tabOf),
    status:
      chip &&
      compact({
        text: label(chip['text'], READER_UI_SCREEN_LIMITS.maxStatusChars),
        tone: checkEnum(chip['tone'], READER_UI_TONES),
      }),
    headerButton:
      button &&
      compact({ id: tapId(button['id']), symbol: symbol(button['symbol']), selected: flag(button['selected']) }),
  });
}
