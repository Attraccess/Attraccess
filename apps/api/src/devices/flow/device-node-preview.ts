// The settings of a device node as short texts for the canvas, at most four rows.
import type { DeviceState, DeviceText } from '@attraccess/plugins-backend-sdk';
import {
  choiceOf,
  conditionKindOf,
  healthRuleOf,
  numberOf,
  optionalAmount,
  startWhenOf,
  waitSecondsOf,
  type Config,
  type HealthChoice,
} from '../model/node-config';
import { ANY_CHANGE, CONDITION_TEXTS, HEALTH_TEXTS, optionsOf, START_WHEN_TEXTS } from './device-node-fields';

export type PreviewRow = {
  label: string;
  value: string;
  translations: Record<string, { label: string; value: string }>;
};

export const NOT_SELECTED: DeviceText = { en: 'Not selected', de: 'Nicht ausgewählt' };
export const sameText = (value: string): DeviceText => ({ en: value, de: value });
export const joinedTexts = (texts: readonly DeviceText[]): DeviceText => ({
  en: texts.map(({ en }) => en).join(', '),
  de: texts.map(({ de }) => de).join(', '),
});

export const previewRow = (label: DeviceText, value: DeviceText): PreviewRow => ({
  label: label.en,
  value: value.en,
  translations: { de: { label: label.de, value: value.de } },
});

/** A number as the language writes it, with its unit: never split across two lines of the canvas. */
function amount(value: unknown, unit: string | null | undefined): DeviceText {
  const number = numberOf(value);
  if (number === null) return sameText('?');
  const text = (lang: string) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: 6 }).format(number) + (unit ? `\u00a0${unit}` : '');
  return { en: text('en'), de: text('de') };
}

function choice(state: DeviceState, value: unknown): DeviceText {
  if (choiceOf(state, value) === null) return sameText('?');
  return optionsOf(state).find((option) => option.value === value)?.name ?? sameText(String(value));
}

const joined = (a: DeviceText, b: DeviceText): DeviceText => ({ en: `${a.en} ${b.en}`, de: `${a.de} ${b.de}` });

export function startText(config: Config, state: DeviceState): DeviceText {
  const when = startWhenOf(config, state);
  if (!when) return NOT_SELECTED;
  if (when === 'becomes') return joined(START_WHEN_TEXTS.becomes, choice(state, config.equals));
  if (when === 'any') {
    const least = optionalAmount(config.minimumChange);
    return least && state.type === 'number'
      ? joined({ en: 'Any change of at least', de: 'Jede Änderung ab' }, amount(least, state.unit))
      : ANY_CHANGE;
  }
  const verb = when === 'above' ? { en: 'Rises above', de: 'Steigt über' } : { en: 'Falls below', de: 'Fällt unter' };
  return joined(verb, amount(config.limit, state.unit));
}

export function conditionText(config: Config, state: DeviceState): DeviceText {
  const kind = conditionKindOf(config, state);
  if (!kind) return NOT_SELECTED;
  const goal = state.type === 'number' ? amount(config.limit, state.unit) : choice(state, config.equals);
  return joined(CONDITION_TEXTS[kind], goal);
}

function secondsText(seconds: number): string {
  if (seconds % 3600 === 0) return `${seconds / 3600}\u00a0h`;
  return seconds % 60 === 0 ? `${seconds / 60}\u00a0min` : `${seconds}\u00a0s`;
}

/** What is waited for, and how long at most. */
export function upTo(config: Config, text: DeviceText): DeviceText {
  const seconds = waitSecondsOf(config);
  if (seconds === null) return text;
  const limit = secondsText(seconds);
  return { en: `${text.en}, up to ${limit}`, de: `${text.de}, höchstens ${limit}` };
}

export function healthText(config: Config): DeviceText {
  const rule = healthRuleOf(config);
  if (!rule) return NOT_SELECTED;
  if (!rule.states) return ANY_CHANGE;
  return joinedTexts([...rule.states].map((state) => HEALTH_TEXTS[state as HealthChoice]));
}
