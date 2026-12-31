// Sends the plugin's messages, once each, in the language of the person.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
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

  async problem(userId: number, message: PrintMessage, reason: { en: string; de: string }): Promise<void> {
    const de = await this.german(userId);
    await this.dispatch({
      category: CATEGORY_PROBLEM,
      recipients: [userId],
      title: de ? 'Problem mit Ihrem Druck' : 'Problem with your print',
      body: `${message.fileName} · ${message.printerName}: ${de ? reason.de : reason.en}`,
      url: message.url,
      severity: 'warning',
      dedupeKey: `${message.key}-problem`,
      email: {
        template: 'print-problem',
        variables: {
          printer: { name: message.printerName, path: message.url },
          print: { fileName: message.fileName, reason: de ? reason.de : reason.en },
        },
      },
    });
  }

  async notStarted(userId: number, message: PrintMessage, reason: { en: string; de: string }): Promise<void> {
    const de = await this.german(userId);
    await this.dispatch({
      category: CATEGORY_PROBLEM,
      recipients: [userId],
      title: de ? 'Ihr Druck wurde nicht gestartet' : 'Your print was not started',
      body: `${message.fileName} · ${message.printerName}: ${de ? reason.de : reason.en}`,
      url: message.url,
      severity: 'warning',
      dedupeKey: `${message.key}-not-started`,
      email: {
        template: 'print-not-started',
        variables: {
          printer: { name: message.printerName, path: message.url },
          print: { fileName: message.fileName, reason: de ? reason.de : reason.en },
        },
      },
    });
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
