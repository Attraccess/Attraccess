// Notification categories and the e-mails administrators can edit.
import type { PluginEmailTemplate, PluginNotificationCategory } from '@attraccess/plugins-backend-sdk';

export const CATEGORY_FINISHED = 'print-finished';
export const CATEGORY_PROBLEM = 'print-problem';
export const CATEGORY_NO_SESSION = 'print-without-session';

export const NOTIFICATION_CATEGORIES: PluginNotificationCategory[] = [
  { id: CATEGORY_FINISHED, label: { en: 'Print finished', de: 'Druck fertig' } },
  {
    id: CATEGORY_PROBLEM,
    label: {
      en: 'Print not started, failed or paused by the printer',
      de: 'Druck nicht gestartet, fehlgeschlagen oder vom Drucker pausiert',
    },
  },
  { id: CATEGORY_NO_SESSION, label: { en: 'Print without a session', de: 'Druck ohne Sitzung' } },
];

interface Spec {
  id: string;
  label: { en: string; de: string };
  subject: [en: string, de: string];
  text: [en: string, de: string];
  button: [en: string, de: string];
  variables: string[];
}

const SPECS: Spec[] = [
  {
    id: 'print-finished',
    label: { en: '3D print finished', de: '3D-Druck fertig' },
    subject: ['Your print on {{printer.name}} is finished', 'Ihr Druck auf {{printer.name}} ist fertig'],
    text: [
      'Your print “{{print.fileName}}” on {{printer.name}} is finished. Please collect it.',
      'Ihr Druck „{{print.fileName}}“ auf {{printer.name}} ist fertig. Bitte holen Sie ihn ab.',
    ],
    button: ['Open in Attraccess', 'In Attraccess öffnen'],
    variables: ['printer.name', 'print.fileName'],
  },
  {
    id: 'print-problem',
    label: { en: '3D print failed or paused', de: '3D-Druck fehlgeschlagen oder pausiert' },
    subject: ['Problem with your print on {{printer.name}}', 'Problem mit Ihrem Druck auf {{printer.name}}'],
    text: [
      'Your print “{{print.fileName}}” on {{printer.name}} did not go on: {{print.reason}}',
      'Ihr Druck „{{print.fileName}}“ auf {{printer.name}} läuft nicht weiter: {{print.reason}}',
    ],
    button: ['Open in Attraccess', 'In Attraccess öffnen'],
    variables: ['printer.name', 'print.fileName', 'print.reason'],
  },
  {
    id: 'print-not-started',
    label: { en: '3D print not started', de: '3D-Druck nicht gestartet' },
    subject: ['Your print on {{printer.name}} was not started', 'Ihr Druck auf {{printer.name}} wurde nicht gestartet'],
    text: [
      'Your print “{{print.fileName}}” on {{printer.name}} was not started: {{print.reason}}',
      'Ihr Druck „{{print.fileName}}“ auf {{printer.name}} wurde nicht gestartet: {{print.reason}}',
    ],
    button: ['Open in Attraccess', 'In Attraccess öffnen'],
    variables: ['printer.name', 'print.fileName', 'print.reason'],
  },
  {
    id: 'print-unconfirmed',
    label: { en: '3D print start not confirmed', de: 'Start des 3D-Drucks nicht bestätigt' },
    subject: ['Did your print on {{printer.name}} start?', 'Hat Ihr Druck auf {{printer.name}} begonnen?'],
    text: [
      'It is not known whether your print “{{print.fileName}}” on {{printer.name}} started: {{print.reason}}',
      'Es ist nicht bekannt, ob Ihr Druck „{{print.fileName}}“ auf {{printer.name}} begonnen hat: {{print.reason}}',
    ],
    button: ['Open in Attraccess', 'In Attraccess öffnen'],
    variables: ['printer.name', 'print.fileName', 'print.reason'],
  },
  {
    id: 'print-without-session',
    label: { en: '3D print without a session', de: '3D-Druck ohne Sitzung' },
    subject: ['A print without a session on {{printer.name}}', 'Druck ohne Sitzung auf {{printer.name}}'],
    text: [
      '{{printer.name}} has been printing “{{print.fileName}}” for five minutes and nobody has started a session on {{resource.name}}.',
      '{{printer.name}} druckt seit fünf Minuten „{{print.fileName}}“, ohne dass jemand eine Sitzung an {{resource.name}} gestartet hat.',
    ],
    button: ['Open the resource', 'Ressource öffnen'],
    variables: ['printer.name', 'print.fileName', 'resource.name'],
  },
];

// The variables stay Handlebars; the sentences go through `t` so administrators can translate them.
const templated = (key: string, en: string, variables: string[]): string => {
  const args = variables.map((name) => `${name.replace('.', '_')}=${name}`).join(' ');
  const source = en.replace(/\{\{([a-z]+)\.([a-zA-Z]+)\}\}/g, '{$1_$2}').replace(/[\\"]/g, '\\$&');
  return `{{t "${key}" "${source}" ${args}}}`;
};

const german = (de: string) => de.replace(/\{\{([a-z]+)\.([a-zA-Z]+)\}\}/g, '{$1_$2}');

export const EMAIL_TEMPLATES: PluginEmailTemplate[] = SPECS.map((spec) => ({
  id: spec.id,
  label: spec.label,
  variables: [...spec.variables, 'printer.path'],
  subject: templated('subject', spec.subject[0], spec.variables),
  body: [
    '<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">',
    '  <mj-column>',
    `    <mj-text>${templated('greeting', 'Hello {{user.displayName}},', ['user.displayName'])}</mj-text>`,
    `    <mj-text>${templated('text', spec.text[0], spec.variables)}</mj-text>`,
    `    <mj-button href="{{host.frontend}}{{printer.path}}" align="center">${templated('button', spec.button[0], [])}</mj-button>`,
    '  </mj-column>',
    '</mj-section>',
  ].join('\n'),
  translations: {
    de: {
      subject: german(spec.subject[1]),
      greeting: 'Hallo {user_displayName},',
      text: german(spec.text[1]),
      button: spec.button[1],
    },
  },
}));
