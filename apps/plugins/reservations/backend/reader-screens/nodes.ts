import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiTone } from '@attraccess/plugins-backend-sdk';

type ButtonOptions = Partial<Omit<ReaderUiButtonNode, 't' | 'id' | 'text'>>;

/** A secondary button; `primary` ones are made with {@link primary}. Unset options are left out of the message. */
export function button(id: string, text: string, options: ButtonOptions = {}): ReaderUiButtonNode {
  const set = Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined && value !== false),
  ) as ButtonOptions;
  return { t: 'button', id, text, variant: 'secondary', ...set };
}

export const primary = (id: string, text: string, options: ButtonOptions = {}): ReaderUiButtonNode =>
  button(id, text, { ...options, variant: 'primary' });

type TextNode = Extract<ReaderUiNode, { t: 'text' }>;
export const line = (text: string, options: Partial<Omit<TextNode, 't' | 'text'>> = {}): TextNode => ({
  t: 'text',
  text,
  ...options,
});

export const row = (c: ReaderUiNode[], gap?: number): ReaderUiNode => ({
  t: 'row',
  ...(gap === undefined ? {} : { gap }),
  c,
});

export const column = (c: ReaderUiNode[], gap?: number): ReaderUiNode => ({
  t: 'col',
  ...(gap === undefined ? {} : { gap }),
  c,
});

export const panel = (tone: ReaderUiTone, c: ReaderUiNode[]): ReaderUiNode => ({ t: 'col', tone, gap: 4, c });

const ARROW_WIDTH = 56;
const TODAY_WIDTH = 76;

/** An arrow with the value it leads to; disabled without one. */
export const arrow = (id: string, icon: 'previous' | 'next', value: number | null): ReaderUiButtonNode =>
  button(id, '', { icon, w: ARROW_WIDTH, ...(value === null ? { disabled: true } : { value }) });

/** The Today button: the same place on every screen with dates. */
export const todayButton = (text: string, value: number, disabled: boolean): ReaderUiButtonNode =>
  button('today', text, { w: TODAY_WIDTH, value, disabled });
