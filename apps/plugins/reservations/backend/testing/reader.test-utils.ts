import {
  READER_UI_BACK_ACTION,
  READER_UI_CAPABILITIES_NONE,
  READER_UI_LIMITS,
  READER_UI_RESERVED_STATUS_STRINGS,
  READER_UI_SCREEN_LIMITS,
  READER_UI_SLOT_NODE_BUDGET,
  type ReaderUiActionResult,
  type ReaderUiButtonNode,
  type ReaderUiCapabilities,
  type ReaderUiNode,
  type ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';
import type { BackgroundServices } from './background-services.test-utils';
import type { Harness } from './harness.test-utils';

export const SCREEN_READER: ReaderUiCapabilities = {
  ...READER_UI_CAPABILITIES_NONE,
  input: { ...READER_UI_CAPABILITIES_NONE.input, touch: true },
  screens: { version: 1 },
} as ReaderUiCapabilities;

/** A reader with the texts in its status line and on its card, and with plugin buttons as tiles. */
export const TILE_READER: ReaderUiCapabilities = { ...SCREEN_READER, details: { version: 1 } };

const childrenOf = (node: ReaderUiNode): ReaderUiNode[] => (node.t === 'col' || node.t === 'row' ? (node.c ?? []) : []);
export const flatten = (node: ReaderUiNode): ReaderUiNode[] => [node, ...childrenOf(node).flatMap(flatten)];

/** Like the host's `isCoreStatusString`: only the host may show the state of the machine. */
const isCoreStatus = (text: string) =>
  READER_UI_RESERVED_STATUS_STRINGS.includes(text.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''));

/** The envelope the host adds around a screen (ids, revision, session, resource). */
const ENVELOPE_BYTES = 320;

/** The host's rules a screen or slot has to meet (apps/api reader-ui validation, which a plugin cannot import). */
export function expectHostAccepts(nodes: ReaderUiNode[], maxNodes: number): void {
  const all = nodes.flatMap(flatten);
  expect(all.length).toBeLessThanOrEqual(maxNodes);
  expect(Buffer.byteLength(JSON.stringify(nodes))).toBeLessThanOrEqual(
    READER_UI_LIMITS.maxPayloadBytes - ENVELOPE_BYTES,
  );
  for (const node of all) {
    if (node.t === 'text' || node.t === 'badge') {
      expect(node.text).toMatch(/^[\x20-\x7e\xa0-\xff]+$/);
      expect(node.text.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxTextChars);
      expect([node.text, isCoreStatus(node.text)]).toEqual([node.text, false]);
    }
    if (node.t === 'button') {
      expect(node.id).toMatch(READER_UI_LIMITS.idPattern);
      expect(node.text || node.icon).toBeTruthy();
      expect(`${node.text}${node.caption ?? ''}`).toMatch(/^[\x20-\x7e\xa0-\xff]*$/);
      expect(node.text.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxButtonChars);
      expect(node.value ?? 0).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxValue);
    }
    if (node.t === 'timeline') {
      const { cells, ticks, legend, selected, previous, spanMinutes } = node;
      expect(cells).toMatch(/^[frmxo]+$/);
      expect(cells.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxTimelineCells);
      expect(ticks.length).toBeLessThanOrEqual(5);
      expect(legend.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxTimelineLegend);
      for (const span of [selected, previous]) {
        if (!span) continue;
        expect(span[0]).toBeGreaterThanOrEqual(0);
        expect(span[0]).toBeLessThan(span[1]);
        expect(span[1]).toBeLessThanOrEqual(spanMinutes);
      }
    }
  }
}

/** A reader with a signed-in card, as the host drives the plugin: it only taps what the screen offers. */
export class TestReader {
  screen: ReaderUiScreen | null = null;
  notice: string | undefined;

  constructor(
    private readonly h: Harness,
    private readonly services: BackgroundServices,
    private readonly signedIn: {
      userId?: number;
      resourceId?: number;
      language?: 'en' | 'de';
      capabilities?: ReaderUiCapabilities;
    },
  ) {}

  private get base() {
    const { userId, resourceId = 1, language = 'en', capabilities = SCREEN_READER } = this.signedIn;
    return { readerId: 1, resourceId, userId, language, capabilities };
  }

  /** The plugin's buttons on the resource page. */
  async page(): Promise<ReaderUiNode[]> {
    const slot = await this.services.readerScreens.getActions(this.base);
    if (slot) expectHostAccepts([slot.tree], READER_UI_SLOT_NODE_BUDGET['resource.details.actions']);
    return slot ? childrenOf(slot.tree) : [];
  }

  async tapPage(id: string, value?: number): Promise<this> {
    const offered = (await this.page()).some((n) => n.t === 'button' && n.id === id && n.value === value);
    if (!offered) throw new Error(`The resource page does not offer ${id} ${value ?? ''}`);
    return this.send(id, value);
  }

  /** Taps the button with this id; the value tells buttons with the same id apart. */
  async tap(id: string, value?: number): Promise<this> {
    const matches = this.buttons().filter((b) => b.id === id && (value === undefined || b.value === value));
    if (matches.length !== 1) throw new Error(`${matches.length} buttons ${id} ${value ?? ''} on ${this.dump()}`);
    if (matches[0].disabled) throw new Error(`${id} is disabled on ${this.dump()}`);
    return this.send(id, matches[0].value);
  }

  /** Taps the button that leads to the review before a booking is made or changed, and confirms there. */
  async book(id: string): Promise<this> {
    await this.tap(id);
    if (this.screen?.key !== 'review') throw new Error(`${id} did not lead to the review: ${this.dump()}`);
    return this.tap('confirm');
  }

  /** Taps the button with this text or caption. */
  tapText(text: string): Promise<this> {
    const found = this.buttons().find((b) => b.text === text || b.caption === text);
    if (!found) throw new Error(`No button "${text}" on ${this.dump()}`);
    return this.tap(found.id, found.value);
  }

  arrow(id: string, icon: 'previous' | 'next'): Promise<this> {
    return this.tap(id, this.arrowNode(id, icon).value);
  }

  arrowNode(id: string, icon: 'previous' | 'next'): ReaderUiButtonNode {
    const found = this.buttons().find((b) => b.id === id && b.icon === icon);
    if (!found) throw new Error(`No ${icon} arrow on ${this.dump()}`);
    return found;
  }

  back(): Promise<this> {
    if (this.screen?.back !== 'action') throw new Error(`Back closes ${this.dump()}`);
    return this.send(READER_UI_BACK_ACTION);
  }

  /** Sends a tap without looking whether it is offered (the bar, the calendar and forged taps). */
  async send(actionId: string, value?: number): Promise<this> {
    const { userId = -1, ...base } = this.base;
    const { key, state } = this.screen ?? {};
    const result = await this.services.readerScreens.onAction({
      ...base,
      userId,
      actionId,
      value,
      // The host keeps the state as JSON.
      screen: key === undefined ? undefined : { key, state: JSON.parse(JSON.stringify(state ?? null)) },
      now: this.h.clock(),
    });
    this.show(result);
    return this;
  }

  private show(result: ReaderUiActionResult): void {
    this.notice = 'close' in result ? result.notice?.text : undefined;
    this.screen = 'screen' in result ? result.screen : null;
    if (!this.screen) return;
    const { body, actions = [], title, state } = this.screen;
    expectHostAccepts([body, ...actions], READER_UI_SCREEN_LIMITS.maxNodes);
    expect(title.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxTitleChars);
    expect(actions.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxActions);
    expect(JSON.stringify(state).length).toBeLessThan(READER_UI_SCREEN_LIMITS.maxStateBytes);
  }

  nodes(): ReaderUiNode[] {
    return this.screen ? [this.screen.body, ...(this.screen.actions ?? [])].flatMap(flatten) : [];
  }

  buttons(): ReaderUiButtonNode[] {
    return this.nodes().filter((node): node is ReaderUiButtonNode => node.t === 'button');
  }

  find<T extends ReaderUiNode['t']>(type: T): Extract<ReaderUiNode, { t: T }> {
    const node = this.nodes().find((candidate) => candidate.t === type);
    if (!node) throw new Error(`No ${type} on ${this.dump()}`);
    return node as Extract<ReaderUiNode, { t: T }>;
  }

  texts(): string[] {
    return this.nodes().flatMap((node) => (node.t === 'text' || node.t === 'badge' ? [node.text] : []));
  }

  selected(): string[] {
    return this.buttons()
      .filter((b) => b.selected)
      .map((b) => b.text);
  }

  private dump(): string {
    return JSON.stringify({ key: this.screen?.key, texts: this.texts(), buttons: this.buttons().map((b) => b.id) });
  }
}
