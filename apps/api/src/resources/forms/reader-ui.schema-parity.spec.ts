import { readFileSync } from 'fs';
import { join } from 'path';
import {
  READER_UI_BACK_ACTION,
  READER_UI_BUTTON_ICONS,
  READER_UI_BUTTON_VARIANTS,
  READER_UI_CALENDAR_MARKS,
  READER_UI_CANVAS,
  READER_UI_CANVAS_ALIGN,
  READER_UI_CANVAS_COLORS,
  READER_UI_COMPONENTS,
  READER_UI_DETAILS_TEXTS_VERSION,
  READER_UI_SCREEN_DISMISS_REASONS,
  READER_UI_SCREEN_LIMITS,
  READER_UI_SCREEN_TEXT_STYLES,
  READER_UI_SCREEN_TIMING,
  READER_UI_SCREEN_VERSION,
  READER_UI_TIMELINE_CELLS,
  READER_UI_TIMELINE_DRAG,
  READER_UI_TIMELINE_LEGEND,
  READER_UI_ICONS,
  READER_UI_LIMITS,
  READER_UI_RESERVED_STATUS_STRINGS,
  READER_UI_SCHEMA_VERSION,
  READER_UI_SLOTS,
  READER_UI_SLOT_NODE_BUDGET,
  READER_UI_STEP_KINDS,
  READER_UI_SYMBOLS,
  READER_UI_TEXT_STYLES,
  READER_UI_TIMING,
  READER_UI_TONES,
} from '@attraccess/plugins-backend-sdk';

const firmwareUi = (file: string) =>
  readFileSync(join(__dirname, '../../../../../apps/attractap/firmware/src/display/ui', file), 'utf8');
const header = firmwareUi('ui_schema.hpp');
const record = firmwareUi('ui_record.cpp');
const screenHeader = firmwareUi('ui_screen_schema.hpp');
const screenRecord = firmwareUi('ui_screen_record.cpp');
const canvasParse = firmwareUi('ui_canvas_parse.cpp');
const canvasRecord = firmwareUi('ui_canvas_record.hpp');
const stepParse = firmwareUi('ui_step_parse.hpp');

/** Source between two markers, so a string compare is attributed to the right parser. */
function section(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error(`firmware source changed: cannot find ${from} .. ${to}`);
  return source.slice(start, end);
}

/** Every literal the firmware compares variable `name` against (`strcmp(name, "...")`). */
function compared(source: string, name: string): string[] {
  const found = [...source.matchAll(new RegExp(`strcmp\\(${name},\\s*"([^"]*)"\\)`, 'g'))].map((m) => m[1]);
  return [...new Set(found)].sort();
}

/** C string literals of an array initializer, with `\\xHH` escapes decoded as UTF-8 bytes. */
function cStringArray(source: string, name: string): string[] {
  const body = new RegExp(`${name}\\[\\]\\s*=\\s*\\{([\\s\\S]*?)\\};`).exec(source)?.[1];
  if (!body) throw new Error(`firmware source is missing ${name}[]`);
  // Two literals without a comma are one string: an escape must not swallow the hex-like letter after it.
  return [...body.replace(/"\s+"/g, '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => {
    const bytes = m[1].replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    return Buffer.from(bytes, 'latin1').toString('utf8');
  });
}

const sorted = (values: readonly string[]) => [...values].sort();

function constant(name: string, source = header): number {
  const match = new RegExp(`constexpr\\s+(?:int|size_t)\\s+${name}\\s*=\\s*(\\d+);`).exec(source);
  if (!match) throw new Error(`ui_schema.hpp is missing ${name}`);
  return Number(match[1]);
}

function str(name: string, source = header): string {
  const match = new RegExp(`constexpr\\s+const\\s+char\\s*\\*\\s*${name}\\s*=\\s*"([^"]+)";`).exec(source);
  if (!match) throw new Error(`ui_schema.hpp is missing ${name}`);
  return match[1];
}

describe('ui_schema.hpp parity with the SDK', () => {
  it('matches numeric limits', () => {
    expect(constant('SCHEMA_VERSION')).toBe(READER_UI_SCHEMA_VERSION);
    expect(constant('MAX_PAYLOAD_BYTES')).toBe(READER_UI_LIMITS.maxPayloadBytes);
    expect(constant('MAX_FRAME_BYTES')).toBe(READER_UI_LIMITS.maxFrameBytes);
    expect(constant('MAX_NODES')).toBe(READER_UI_LIMITS.maxNodes);
    expect(constant('MAX_DEPTH')).toBe(READER_UI_LIMITS.maxDepth);
    expect(constant('MAX_LIVE_NODES')).toBe(READER_UI_LIMITS.maxLiveNodes);
    expect(constant('MAX_TEXT_CHARS')).toBe(READER_UI_LIMITS.maxTextChars);
    expect(constant('MAX_LABEL_BYTES')).toBe(READER_UI_LIMITS.maxLabelBytes);
    expect(constant('MAX_LIST_ROW_CHARS')).toBe(READER_UI_LIMITS.maxListRowChars);
    expect(constant('MAX_CHOICES')).toBe(READER_UI_LIMITS.maxChoices);
    const idMax = /\{1,(\d+)\}/.exec(READER_UI_LIMITS.idPattern.source)?.[1];
    expect(constant('MAX_ID_CHARS')).toBe(Number(idMax));
  });

  it('matches timing and slot budgets', () => {
    expect(constant('STEP_DEFAULT_TTL_SEC')).toBe(READER_UI_TIMING.stepDefaultTtlSec);
    expect(constant('STEP_MAX_TTL_SEC')).toBe(READER_UI_TIMING.stepMaxTtlSec);
    expect(constant('POST_STOP_DEFAULT_TTL_SEC')).toBe(READER_UI_TIMING.postStopDefaultTtlSec);
    expect(constant('POST_STOP_MAX_TTL_SEC')).toBe(READER_UI_TIMING.postStopMaxTtlSec);
    expect(constant('SLOT_BUDGET_LIST_ROW_STATUS')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_LIST_ROW_STATUS],
    );
    expect(constant('SLOT_BUDGET_DETAILS_HEADER')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_DETAILS_HEADER],
    );
    expect(constant('SLOT_BUDGET_DETAILS_BODY')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_DETAILS_BODY],
    );
    expect(constant('SLOT_BUDGET_DETAILS_SESSION')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_DETAILS_SESSION],
    );
    expect(constant('SLOT_BUDGET_DETAILS_ACTIONS')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS],
    );
    expect(constant('SLOT_BUDGET_DETAILS_STATUS')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_DETAILS_STATUS],
    );
    expect(constant('SLOT_BUDGET_DETAILS_CARD')).toBe(
      READER_UI_SLOT_NODE_BUDGET[READER_UI_SLOTS.RESOURCE_DETAILS_CARD],
    );
  });

  it('matches slot ids', () => {
    expect(str('SLOT_LIST_ROW_STATUS')).toBe(READER_UI_SLOTS.RESOURCE_LIST_ROW_STATUS);
    expect(str('SLOT_DETAILS_HEADER')).toBe(READER_UI_SLOTS.RESOURCE_DETAILS_HEADER);
    expect(str('SLOT_DETAILS_BODY')).toBe(READER_UI_SLOTS.RESOURCE_DETAILS_BODY);
    expect(str('SLOT_DETAILS_SESSION')).toBe(READER_UI_SLOTS.RESOURCE_DETAILS_SESSION);
    expect(str('SLOT_DETAILS_ACTIONS')).toBe(READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS);
    expect(str('SLOT_DETAILS_STATUS')).toBe(READER_UI_SLOTS.RESOURCE_DETAILS_STATUS);
    expect(str('SLOT_DETAILS_CARD')).toBe(READER_UI_SLOTS.RESOURCE_DETAILS_CARD);
    expect(constant('DETAILS_TEXTS_VERSION')).toBe(READER_UI_DETAILS_TEXTS_VERSION);
  });

  describe('ui_record.cpp and ui_step_parse.hpp parity with the SDK', () => {
    const fillNode = section(record, 'Verdict fillNode', 'Verdict flatten');

    it('knows exactly the SDK components', () => {
      expect(compared(fillNode, 't')).toEqual(sorted(READER_UI_COMPONENTS));
    });

    it('knows exactly the SDK icons, tones and text styles', () => {
      expect(compared(fillNode, 'n')).toEqual(sorted(READER_UI_ICONS));
      expect(compared(fillNode, 'st')).toEqual(sorted(READER_UI_TEXT_STYLES));
      expect(compared(section(record, 'bool toneFrom', 'bool smallInt'), 's')).toEqual(sorted(READER_UI_TONES));
      expect(compared(stepParse, 'tone')).toEqual(sorted(READER_UI_TONES));
    });

    it('knows exactly the SDK step kinds plus the Lite card-confirm', () => {
      expect(compared(stepParse, 'kind')).toEqual(sorted([...READER_UI_STEP_KINDS, 'card-confirm']));
    });

    it('reserves exactly the SDK core status strings', () => {
      expect(sorted(cStringArray(record, 'RESERVED'))).toEqual(sorted(READER_UI_RESERVED_STATUS_STRINGS));
    });
  });

  describe('plugin screens', () => {
    const limit = (name: string) => constant(name, screenHeader);

    it('matches the version, the limits and the answer timeout', () => {
      expect(limit('SCREEN_VERSION')).toBe(READER_UI_SCREEN_VERSION);
      expect(limit('MAX_SCREEN_NODES')).toBe(READER_UI_SCREEN_LIMITS.maxNodes);
      expect(limit('MAX_SCREEN_ACTIONS')).toBe(READER_UI_SCREEN_LIMITS.maxActions);
      expect(limit('MAX_SCREEN_TITLE_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxTitleChars);
      expect(limit('MAX_SCREEN_TEXT_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxTextChars);
      expect(limit('MAX_SCREEN_BUTTON_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxButtonChars);
      expect(constant('MAX_BUTTON_WIDTH', screenRecord)).toBe(READER_UI_SCREEN_LIMITS.maxButtonWidth);
      expect(limit('MAX_WEEKDAY_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxWeekdayChars);
      expect(limit('MAX_TICK_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxTickChars);
      expect(limit('MAX_TIMELINE_CELLS')).toBe(READER_UI_SCREEN_LIMITS.maxTimelineCells);
      expect(limit('MAX_TIMELINE_MINUTES')).toBe(READER_UI_SCREEN_LIMITS.maxTimelineMinutes);
      expect(limit('MAX_TIMELINE_TICKS')).toBe(READER_UI_SCREEN_LIMITS.maxTimelineTicks);
      expect(limit('MAX_TIMELINE_LEGEND')).toBe(READER_UI_SCREEN_LIMITS.maxTimelineLegend);
      expect(limit('READER_ANSWER_TIMEOUT_MS')).toBe(READER_UI_SCREEN_TIMING.readerAnswerTimeoutMs);
      expect(str('BACK_ACTION', screenHeader)).toBe(READER_UI_BACK_ACTION);
    });

    it('matches the canvas and the frame with tabs', () => {
      expect(limit('MAX_SCREEN_PAYLOAD_BYTES')).toBe(READER_UI_SCREEN_LIMITS.maxTabsPayloadBytes);
      expect(limit('MAX_SCREEN_TABS')).toBe(READER_UI_SCREEN_LIMITS.maxTabs);
      expect(limit('MAX_TAB_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxTabChars);
      expect(limit('MAX_STATUS_CHARS')).toBe(READER_UI_SCREEN_LIMITS.maxStatusChars);
      expect(limit('CANVAS_WIDTH')).toBe(READER_UI_CANVAS.width);
      expect(limit('CANVAS_HEIGHT')).toBe(READER_UI_CANVAS.height);
      expect(limit('MAX_CANVAS_SHAPES')).toBe(READER_UI_CANVAS.maxShapes);
      expect(limit('MAX_LINE_POINTS')).toBe(READER_UI_CANVAS.maxLinePoints);
    });

    // Colours, places and styles go over the wire as their position.
    it('lists canvas colours, symbols and places in the order of the SDK', () => {
      const words = (source: string, name: string) =>
        [...(new RegExp(`enum class ${name}[^{]*\\{([^}]*)\\}`).exec(source)?.[1] ?? '').matchAll(/\w+/g)].map(
          ([word]) => word.replace(/(?!^)[A-Z]/g, '-$&').toLowerCase(),
        );
      expect(words(screenHeader, 'CanvasColor')).toEqual([...READER_UI_CANVAS_COLORS, 'count']);
      expect(words(screenHeader, 'Symbol')).toEqual(['none', ...READER_UI_SYMBOLS]);
      expect(words(canvasRecord, 'ShapeAlign')).toEqual([...READER_UI_CANVAS_ALIGN]);
      expect(cStringArray(canvasParse, 'SYMBOL_NAMES')).toEqual([...READER_UI_SYMBOLS]);
    });

    it('knows exactly the SDK button looks, text styles, legend kinds, cells and marks', () => {
      expect(compared(screenRecord, 'variant')).toEqual(sorted(READER_UI_BUTTON_VARIANTS));
      expect(compared(screenRecord, 'icon')).toEqual(sorted(READER_UI_BUTTON_ICONS));
      expect(compared(screenRecord, 'ss')).toEqual(sorted(READER_UI_SCREEN_TEXT_STYLES));
      expect(compared(screenRecord, 'lk')).toEqual(sorted(READER_UI_TIMELINE_LEGEND));
      expect(compared(screenRecord, 'dm')).toEqual(sorted(READER_UI_TIMELINE_DRAG));
      expect(screenRecord).toContain(`"${Object.values(READER_UI_TIMELINE_CELLS).join('')}"`);
      expect(screenRecord).toContain(`"${READER_UI_CALENDAR_MARKS}"`);
    });

    it('answers the plugin before the reader gives up waiting', () => {
      expect(READER_UI_SCREEN_TIMING.actionTimeoutMs).toBeLessThan(READER_UI_SCREEN_TIMING.readerAnswerTimeoutMs);
    });

    it('reports closed screens with exactly the SDK reasons', () => {
      const flow = firmwareUi('ui_screen_flow.hpp');
      const names = [...section(flow, 'dismissName', 'class ScreenFlow').matchAll(/return "([^"]+)"/g)].map(
        (m) => m[1],
      );
      expect(sorted([...new Set(names)])).toEqual(sorted(READER_UI_SCREEN_DISMISS_REASONS));
    });
  });
});
