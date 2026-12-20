import type { PluginEmailTemplate } from '@attraccess/plugins-backend-sdk';
import { Condition, Paragraph, TEMPLATE_SPECS, TemplateSpec } from './template-specs';
import { PREVIOUS_GERMAN_TEXTS } from './previous-german-texts';
import { CHANGE_TEMPLATE_SPECS } from './template-specs-change';

/** `{name}` placeholders of the texts and the template variable each is filled from. */
export const PLACEHOLDERS: Readonly<Record<string, string>> = {
  resource: 'resource.name',
  when: 'reservation.when',
  start: 'reservation.startTime',
  end: 'reservation.endTime',
  note: 'reservation.note',
  decision: 'reservation.decisionReason',
  cancel: 'reservation.cancelReason',
  holder: 'holder.name',
  actor: 'actor.name',
  grace: 'checkIn.graceText',
  early: 'checkIn.earlyText',
  mstart: 'maintenance.start',
  mend: 'maintenance.end',
  mreason: 'maintenance.reason',
  bookings: 'maintenance.bookings',
  details: 'health.reason',
  oldwhen: 'change.previousWhen',
  newwhen: 'change.when',
  creason: 'change.reason',
};

const GREETING = { en: 'Hello {name},', de: 'Hallo {name},' };
const PLACEHOLDER = /\{(\w+)\}/g;

const placeholdersOf = (text: string): string[] => [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))];

function tCall(key: string, en: string, extra: Record<string, string> = {}): string {
  const names = placeholdersOf(en);
  const args = names.map((name) => `${name}=${extra[name] ?? PLACEHOLDERS[name] ?? name}`).join(' ');
  return `{{t "${key}" "${en}"${args ? ` ${args}` : ''}}}`;
}

function wrap(condition: Condition | undefined, inner: string): string {
  if (!condition) return inner;
  const [kind, path] = condition.split(':') as ['if' | 'unless', string];
  // mj-raw: MJML drops loose text between its elements, which would silently remove the block helpers.
  return `<mj-raw>{{#${kind} ${path}}}</mj-raw>${inner}<mj-raw>{{/${kind}}}</mj-raw>`;
}

const paragraph = ([key, en, , condition]: Paragraph): string =>
  wrap(condition, `<mj-text padding="0 0 12px 0">${tCall(key, en)}</mj-text>`);

/** The greeting names the user by display name; before ATT-1385 it used the username. */
const GREETING_NAMES = ['user.displayName', 'user.username'] as const;

function body(spec: TemplateSpec, greetingName: (typeof GREETING_NAMES)[number] = 'user.displayName'): string {
  const greeting = `<mj-text padding="0 0 12px 0">{{t "greeting" "${GREETING.en}" name=${greetingName}}}</mj-text>`;
  const buttons = (spec.buttons ?? []).map((b) =>
    wrap(
      b.condition,
      `<mj-button href="{{host.frontend}}${b.path}" align="center">{{t "${b.key}" "${b.en}"}}</mj-button>`,
    ),
  );
  return [
    '<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">',
    '  <mj-column>',
    ...[greeting, ...spec.paragraphs.map(paragraph), ...buttons].map((line) => `    ${line}`),
    '  </mj-column>',
    '</mj-section>',
  ].join('\n');
}

const VARIABLE_PATH = /(?:=|\{\{(?:#(?:if|unless) )?)([a-z][A-Za-z]*(?:\.[A-Za-z]+)+)/g;

function variablesOf(...sources: string[]): string[] {
  return [...new Set(sources.flatMap((source) => [...source.matchAll(VARIABLE_PATH)].map((m) => m[1])))];
}

/** The spec as an earlier release shipped it: retired paragraphs and button labels in place of the current ones. */
function retiredVersion(spec: TemplateSpec): TemplateSpec | null {
  const { retired, retiredButtons } = spec;
  if (!retired && !retiredButtons) return null;
  return {
    ...spec,
    paragraphs: spec.paragraphs.map((paragraph) => retired?.[paragraph[0]] ?? paragraph),
    buttons: spec.buttons?.map((button) => ({ ...button, ...retiredButtons?.[button.key] })),
  };
}

/**
 * Every body an earlier release may have installed: each greeting, with the current texts and with the retired
 * ones in their place. The host moves an installed body that is one of these (nobody edited it) to the current one.
 */
function previousBodies(spec: TemplateSpec): string[] {
  const versions = [spec, retiredVersion(spec)].filter((version): version is TemplateSpec => version !== null);
  const current = body(spec);
  return versions
    .flatMap((version) => GREETING_NAMES.map((name) => body(version, name)))
    .filter((html) => html !== current);
}

const subjectOf = (en: string): string =>
  `{{t "subject" "${en}"${placeholdersOf(en)
    .map((n) => ` ${n}=${PLACEHOLDERS[n]}`)
    .join('')}}}`;

/**
 * German texts earlier releases shipped, by key: the informal ones of before ATT-1524 and the formal ones a later
 * wording change retired (a retired paragraph only when it kept its key, so the stored translation is the old text).
 */
function previousGerman(spec: TemplateSpec): Record<string, string[]> {
  const earlier: Record<string, string[]> = Object.fromEntries(
    Object.entries(PREVIOUS_GERMAN_TEXTS[spec.id] ?? {}).map(([key, texts]) => [key, [...texts]]),
  );
  const add = (key: string, text: string) => (earlier[key] = [...(earlier[key] ?? []), text]);
  for (const [key, [retiredKey, , de]] of Object.entries(spec.retired ?? {})) if (key === retiredKey) add(key, de);
  for (const [key, { de }] of Object.entries(spec.retiredButtons ?? {})) add(key, de);
  if (spec.retiredSubject) add('subject', spec.retiredSubject.de);
  return earlier;
}

function toTemplate(spec: TemplateSpec): PluginEmailTemplate {
  const subject = subjectOf(spec.subject.en);
  const html = body(spec);
  const de: Record<string, string> = { subject: spec.subject.de, greeting: GREETING.de };
  for (const [key, , text] of spec.paragraphs) de[key] = text;
  for (const b of spec.buttons ?? []) de[b.key] = b.de;
  return {
    id: spec.id,
    label: spec.label,
    variables: variablesOf(subject, html),
    subject,
    body: html,
    // Installed templates still greeting by username, or with retired paragraphs, move on unless an admin edited them.
    previousBodies: previousBodies(spec),
    ...(spec.retiredSubject && { previousSubjects: [subjectOf(spec.retiredSubject.en)] }),
    translations: { de },
    // Installed translations that still read as an earlier release shipped them ("du" before ATT-1524, or a retired
    // wording) move to the current text unless an admin edited them.
    previousTranslations: { de: previousGerman(spec) },
  };
}

/** The `PluginBackendModule.emailTemplates` declaration. */
export const EMAIL_TEMPLATES: PluginEmailTemplate[] = [...TEMPLATE_SPECS, ...CHANGE_TEMPLATE_SPECS].map(toTemplate);
/** The declared ids, so a typo at a call site fails the typecheck. */
export type EmailTemplateId = (typeof TEMPLATE_SPECS | typeof CHANGE_TEMPLATE_SPECS)[number]['id'];
