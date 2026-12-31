/** Tells the person who started a setup how it ended, in their language. */
import type { PluginContext, PluginEmailTemplate, PluginNotificationCategory } from '@attraccess/plugins-backend-sdk';
import type { WagoCommissioningSessionRow } from '../storage';

export const SETUP_NOTIFICATION = 'wago-setup';

export const NOTIFICATION_CATEGORIES: PluginNotificationCategory[] = [
  { id: SETUP_NOTIFICATION, label: { en: 'WAGO controller setup', de: 'Einrichtung eines WAGO-Controllers' } },
];

const button = { en: 'Open in Attraccess', de: 'In Attraccess öffnen' };

const template = (
  id: string,
  label: { en: string; de: string },
  subject: { en: string; de: string },
  text: { en: string; de: string },
): PluginEmailTemplate => ({
  id,
  label,
  variables: ['controller.name', 'controller.path', 'user.displayName', 'host.frontend'],
  subject: `{{t "subject" "${subject.en}" name=controller.name}}`,
  body: [
    '<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">',
    '  <mj-column>',
    '    <mj-text>{{t "greeting" "Hello {name}," name=user.displayName}}</mj-text>',
    `    <mj-text>{{t "text" "${text.en}" name=controller.name}}</mj-text>`,
    `    <mj-button href="{{host.frontend}}{{controller.path}}" align="center">{{t "button" "${button.en}"}}</mj-button>`,
    '  </mj-column>',
    '</mj-section>',
  ].join('\n'),
  translations: { de: { subject: subject.de, greeting: 'Hallo {name},', text: text.de, button: button.de } },
});

export const EMAIL_TEMPLATES: PluginEmailTemplate[] = [
  template(
    'wago-setup-done',
    { en: 'WAGO controller ready', de: 'WAGO-Controller bereit' },
    { en: '{name} is ready', de: '{name} ist bereit' },
    {
      en: 'The setup of {name} is finished. Tell Attraccess what is connected to it.',
      de: 'Die Einrichtung von {name} ist abgeschlossen. Legen Sie in Attraccess fest, was daran angeschlossen ist.',
    },
  ),
  template(
    'wago-setup-failed',
    { en: 'WAGO controller setup stopped', de: 'Einrichtung eines WAGO-Controllers abgebrochen' },
    { en: 'The setup of {name} did not finish', de: 'Die Einrichtung von {name} wurde nicht abgeschlossen' },
    {
      en: 'The setup of {name} stopped halfway. Open it to see what to do.',
      de: 'Die Einrichtung von {name} ist auf halbem Weg stehen geblieben. Öffnen Sie sie, um zu sehen, was zu tun ist.',
    },
  ),
];

export class SetupNotifier {
  constructor(private readonly context: PluginContext) {}

  private async german(userId: number): Promise<boolean> {
    try {
      return (await this.context.hostData.users.getLocales([userId])).get(userId)?.startsWith('de') ?? false;
    } catch {
      return false;
    }
  }

  private async send(
    userId: number,
    row: WagoCommissioningSessionRow,
    kind: 'done' | 'failed',
    url: string,
    text: { title: [string, string]; body: [string, string] },
  ) {
    const language = (await this.german(userId)) ? 1 : 0;
    const name = row.controllerName ?? row.targetHost;
    try {
      await this.context.notifications.dispatch({
        category: SETUP_NOTIFICATION,
        recipients: [userId],
        title: text.title[language].replace('{name}', () => name),
        body: text.body[language],
        url,
        severity: kind === 'failed' ? 'warning' : 'info',
        dedupeKey: `wago-setup-${row.id}-${kind}-${row.updatedAt}`,
        email: { template: `wago-setup-${kind}`, variables: { controller: { name, path: url } } },
      });
    } catch {
      this.context.logger.warn(`WAGO setup ${row.id}: the notification could not be sent.`);
    }
  }

  done(userId: number, row: WagoCommissioningSessionRow): Promise<void> {
    return this.send(userId, row, 'done', `/devices/wago/${row.managementControllerId}`, {
      title: ['{name} is ready', '{name} ist bereit'],
      body: ['The setup is finished.', 'Die Einrichtung ist abgeschlossen.'],
    });
  }

  failed(userId: number, row: WagoCommissioningSessionRow): Promise<void> {
    return this.send(userId, row, 'failed', `/devices/new/wago?setup=${row.id}`, {
      title: ['The setup of {name} did not finish', 'Die Einrichtung von {name} wurde nicht abgeschlossen'],
      body: ['Open it to see what to do.', 'Öffnen Sie sie, um zu sehen, was zu tun ist.'],
    });
  }
}
