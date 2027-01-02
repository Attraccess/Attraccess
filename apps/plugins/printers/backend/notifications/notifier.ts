// Sends the plugin's messages, once each, in the language of the person.
import { Inject, Injectable } from '@nestjs/common';
import type { DeviceText, PluginContext } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT } from '../constants';
import { CATEGORY_FINISHED, CATEGORY_NO_SESSION, CATEGORY_PROBLEM } from './templates';

export interface PrintMessage {
  /** Tells this message from others: a push with the same key replaces the one before. */
  key: string;
  printerName: string;
  fileName: string;
  url: string;
}

@Injectable()
export class PrinterNotifier {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  private async german(userId: number): Promise<boolean> {
    try {
      return (await this.context.hostData.users.getLocales([userId])).get(userId)?.startsWith('de') ?? false;
    } catch {
      return false;
    }
  }

  private async dispatch(request: Parameters<PluginContext['notifications']['dispatch']>[0]): Promise<void> {
    try {
      await this.context.notifications.dispatch(request);
    } catch (error) {
      this.context.logger.warn?.(`Notification failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  async finished(userId: number, message: PrintMessage): Promise<void> {
    const de = await this.german(userId);
    await this.dispatch({
      category: CATEGORY_FINISHED,
      recipients: [userId],
      title: de ? 'Ihr Druck ist fertig' : 'Your print is finished',
      body: `${message.fileName} · ${message.printerName}`,
      url: message.url,
      dedupeKey: `${message.key}-finished`,
      email: {
        template: 'print-finished',
        variables: { printer: { name: message.printerName, path: message.url }, print: { fileName: message.fileName } },
      },
    });
  }

  /** What keeps a print from going on, or from beginning. */
  private async trouble(
    userId: number,
    message: PrintMessage,
    reason: DeviceText,
    { title, template, key }: { title: DeviceText; template: string; key: string },
  ): Promise<void> {
    const language = (await this.german(userId)) ? 'de' : 'en';
    await this.dispatch({
      category: CATEGORY_PROBLEM,
      recipients: [userId],
      title: title[language],
      body: `${message.fileName} · ${message.printerName}: ${reason[language]}`,
      url: message.url,
      severity: 'warning',
      dedupeKey: `${message.key}-${key}`,
      email: {
        template,
        variables: {
          printer: { name: message.printerName, path: message.url },
          print: { fileName: message.fileName, reason: reason[language] },
        },
      },
    });
  }

  problem(userId: number, message: PrintMessage, reason: DeviceText): Promise<void> {
    const title = { en: 'Problem with your print', de: 'Problem mit Ihrem Druck' };
    return this.trouble(userId, message, reason, { title, template: 'print-problem', key: 'problem' });
  }

  notStarted(userId: number, message: PrintMessage, reason: DeviceText): Promise<void> {
    const title = { en: 'Your print was not started', de: 'Ihr Druck wurde nicht gestartet' };
    return this.trouble(userId, message, reason, { title, template: 'print-not-started', key: 'not-started' });
  }

  /** The printer never answered: it may print all the same. */
  unconfirmed(userId: number, message: PrintMessage, reason: DeviceText): Promise<void> {
    const title = { en: 'Did your print start?', de: 'Hat Ihr Druck begonnen?' };
    return this.trouble(userId, message, reason, { title, template: 'print-unconfirmed', key: 'not-started' });
  }

  async withoutSession(recipients: number[], message: PrintMessage, resourceName: string): Promise<void> {
    for (const userId of recipients) {
      const de = await this.german(userId);
      await this.dispatch({
        category: CATEGORY_NO_SESSION,
        recipients: [userId],
        title: de ? 'Druck ohne Sitzung' : 'Print without a session',
        body: `${message.fileName} · ${message.printerName} (${resourceName})`,
        url: message.url,
        severity: 'warning',
        dedupeKey: `${message.key}-no-session`,
        email: {
          template: 'print-without-session',
          variables: {
            printer: { name: message.printerName, path: message.url },
            print: { fileName: message.fileName },
            resource: { name: resourceName },
          },
        },
      });
    }
  }
}
