// Texts of the battery notices: the in-app title and body per language, and one admin-editable email template per
// notice. English and German, like the rest of the plugin.
import type { PluginEmailTemplate, PluginNotificationCategory } from '@attraccess/plugins-backend-sdk';
import type { BatteryNotice } from './decision';

export type Lang = 'en' | 'de';

export const BATTERY_CATEGORY = 'battery';

export const NOTIFICATION_CATEGORIES: PluginNotificationCategory[] = [
  { id: BATTERY_CATEGORY, label: { en: 'Matter: device batteries', de: 'Matter: Gerätebatterien' } },
];

type Text = { title: string; body: string };
type Texts = Record<Lang, Text>;

/** `{device}` is the device's name, `{percent}` its battery percent (`percentText`). */
const TEXTS: Record<BatteryNotice, Texts> = {
  warning: {
    en: {
      title: 'Battery low: {device}',
      body: 'The battery of {device} reports a low level ({percent}). Plan to replace or charge it.',
    },
    de: {
      title: 'Batterie schwach: {device}',
      body: 'Die Batterie von {device} meldet einen niedrigen Stand ({percent}). Sie sollte bald getauscht oder geladen werden.',
    },
  },
  critical: {
    en: {
      title: 'Battery critical: {device}',
      body: 'The battery of {device} reports a critical level ({percent}). Replace or charge it now, or the device stops working.',
    },
    de: {
      title: 'Batterie kritisch: {device}',
      body: 'Die Batterie von {device} meldet einen kritischen Stand ({percent}). Sie muss jetzt getauscht oder geladen werden, sonst fällt das Gerät aus.',
    },
  },
  replacement: {
    en: { title: 'Replace battery: {device}', body: '{device} reports that its battery needs replacing.' },
    de: { title: 'Batterie tauschen: {device}', body: '{device} meldet, dass die Batterie getauscht werden muss.' },
  },
  fault: {
    en: { title: 'Charging fault: {device}', body: '{device} reports a fault while charging its battery.' },
    de: { title: 'Ladefehler: {device}', body: '{device} meldet einen Fehler beim Laden der Batterie.' },
  },
};

const LABELS: Record<BatteryNotice, { en: string; de: string }> = {
  warning: { en: 'Matter: battery low', de: 'Matter: Batterie schwach' },
  critical: { en: 'Matter: battery critical', de: 'Matter: Batterie kritisch' },
  replacement: { en: 'Matter: replace battery', de: 'Matter: Batterie tauschen' },
  fault: { en: 'Matter: charging fault', de: 'Matter: Ladefehler' },
};

/** Template variables of the placeholders. */
const VARIABLES: Record<string, string> = { device: 'device.name', percent: 'battery.percent' };
const PLACEHOLDER = /\{(\w+)\}/g;

const fill = (text: string, values: Record<string, string>) =>
  text.replace(PLACEHOLDER, (match, name: string) => values[name] ?? match);

/** Fills `{percent}` when the device reports only its own charge level, not a percent: the level alone is named. */
const NO_PERCENT: Record<Lang, string> = { en: 'no percentage reported', de: 'ohne Prozentangabe' };

/** The `{percent}` of a notice as the language writes it ("18%", "18 %"); never the raw charge level. */
export function percentText(percent: number | null, lang: Lang): string {
  if (percent === null) return NO_PERCENT[lang];
  return lang === 'de' ? `${percent} %` : `${percent}%`;
}

/** The in-app notice in one language. */
export function noticeText(notice: BatteryNotice, lang: Lang, values: { device: string; percent: string }): Text {
  const text = TEXTS[notice][lang];
  return { title: fill(text.title, values), body: fill(text.body, values) };
}

export const templateId = (notice: BatteryNotice) => `battery-${notice}`;

function tCall(key: string, en: string): string {
  const args = [...en.matchAll(PLACEHOLDER)].map(([, name]) => ` ${name}=${VARIABLES[name]}`).join('');
  return `{{t "${key}" "${en}"${args}}}`;
}

function template(notice: BatteryNotice): PluginEmailTemplate {
  const { en, de } = TEXTS[notice];
  const body = [
    '<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">',
    '  <mj-column>',
    `    <mj-text padding="0 0 12px 0">{{t "greeting" "Hello {name}," name=user.displayName}}</mj-text>`,
    `    <mj-text padding="0 0 12px 0">${tCall('body', en.body)}</mj-text>`,
    '    <mj-button href="{{host.frontend}}/matter/devices/{{device.nodeId}}" align="center">{{t "open" "Open the device"}}</mj-button>',
    '  </mj-column>',
    '</mj-section>',
  ].join('\n');
  return {
    id: templateId(notice),
    label: LABELS[notice],
    variables: ['device.name', 'device.nodeId', 'battery.percent'],
    subject: tCall('subject', en.title),
    body,
    translations: { de: { subject: de.title, body: de.body, greeting: 'Hallo {name},', open: 'Gerät öffnen' } },
  };
}

export const EMAIL_TEMPLATES: PluginEmailTemplate[] = (['warning', 'critical', 'replacement', 'fault'] as const).map(
  template,
);
