import {
  EmailTemplateRecord,
  EmailTemplateType,
  NotificationRecipient,
  ResourceHealthStatus,
} from '@attraccess/application-models';
import { formatCredits, formatUserDisplayName, toExactCredits, getSupportedDeviceLanguage } from '@attraccess/shared';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { announcingSmtpOutcome } from './smtp-delivery-outcome.event';
import { EmailLayoutService } from '../email-layout/email-layout.service';
import { EmailTemplateKey, EmailTemplateService } from '../email-template/email-template.service';
import { ExternalCallTimer } from '../metrics/instrumentation/external/external.helper';
import { MetricsService } from '../metrics/metrics.service';
import { SettingsService } from '../settings/settings.service';
import { emailDateTimeFormatter, emailDateTimeLocale } from './email-date-time';
import { notificationPreferencesLabel, projectRoleLabel } from './email-localized-labels';
import { describeAllocation, receiptFormatters, receiptUsageContext } from './usage-receipt-allocation';
import { EMAIL_RECIPIENT_DIRECTORY, EmailRecipientDirectory } from './email-recipient-directory.port';
import {
  EmailResourceRef,
  InvitedProject,
  ProjectInvitationDetails,
  ReceiptRecipient,
  ReceiptTransaction,
  ReceiptUsage,
} from './email-receipt.types';
import * as Handlebars from 'handlebars';
import { createTransport } from 'nodemailer';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { TransactionScope } from '../database/unit-of-work';

export const EMAIL_LOGO_CID = 'attraccess-logo';

export const EMAIL_LOGO_PATH =
  [join(__dirname, 'assets', 'logo.png'), join(__dirname, '..', 'assets', 'logo.png')].find(existsSync) ??
  join(__dirname, 'assets', 'logo.png');
const LOGO = { filename: 'logo.png', path: EMAIL_LOGO_PATH, contentType: 'image/png', cid: EMAIL_LOGO_CID };

@Injectable()
export class EmailService {
  constructor(
    protected readonly settingsService: SettingsService,
    protected readonly emailTemplateService: EmailTemplateService,
    protected readonly emailLayoutService: EmailLayoutService,
    protected readonly metricsService: MetricsService,
    protected readonly externalCallTimer: ExternalCallTimer,
    @Inject(EMAIL_RECIPIENT_DIRECTORY)
    protected readonly recipients: EmailRecipientDirectory,
    @Optional() protected readonly events?: EventEmitter2,
  ) {
    this.logger.debug('Initializing EmailService');
  }

  protected readonly logger = new Logger(EmailService.name);

  async sendProjectInvitationEmail(
    invitedUser: NotificationRecipient,
    project: InvitedProject,
    invitation: ProjectInvitationDetails,
  ) {
    const url = await this.settingsService.getUrl();
    if (!url) throw new Error('Application URL not configured');
    const invitationUrl = `${url}/projects?invitationId=${invitation.id}`;

    const context = {
      ...(await this.getBaseContext(invitedUser)),
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
      },
      inviter: {
        username: invitation.inviter?.username,
        firstName: invitation.inviter?.firstName ?? null,
        lastName: invitation.inviter?.lastName ?? null,
        displayName: invitation.inviter ? formatUserDisplayName(invitation.inviter) : undefined,
        // No e-mail address: the invited person learns who invited them, not how to reach them (ATT-1449).
      },
      invitation: {
        id: invitation.id,
        role: await projectRoleLabel(this.settingsService, invitedUser, invitation.requestedRole),
      },
      invitationUrl,
    };

    await this.sendEmail(invitedUser, EmailTemplateType.PROJECT_INVITATION, context);
  }

  public async sendResourceUsageBillingSummaryEmail(
    user: ReceiptRecipient,
    transaction: ReceiptTransaction,
    usage: ReceiptUsage,
    currencyMinorUnit: number,
    /** The charged part ended at a project switch: the session continues with a later part. */
    continues = false,
  ) {
    if (!user?.email) {
      return;
    }

    // Receipts describe the settled transaction, including its original rounding.
    const roundedMinutes = transaction.items?.find(
      (item) => item.name === 'PER_MINUTE' && item.meterQuantity == null && item.meterCreditsPerUnit == null,
    )?.quantity;
    const language = await this.settingsService.resolveLanguage(user.locale);
    const formatDateTime = emailDateTimeFormatter(language, user.dateTimeLocale);
    const { secondsFormatter, formatRange } = receiptFormatters(
      getSupportedDeviceLanguage(user.locale) ? user.locale : language,
      emailDateTimeLocale(language, user.dateTimeLocale),
    );

    const items = (transaction.items ?? []).map((item) => ({
      ...describeAllocation(item, secondsFormatter, currencyMinorUnit, formatRange),
      name: item.name,
      description: item.description,
      quantity:
        item.meterCreditsPerUnit != null && item.meterQuantity == null ? '—' : (item.meterQuantity ?? item.quantity),
      isUnavailable: item.meterCreditsPerUnit != null && item.meterQuantity == null && !item.allocation?.pending,
      unitPrice:
        item.meterCreditsPerUnit != null
          ? formatCredits(item.meterCreditsPerUnit, currencyMinorUnit, { useGrouping: false })
          : formatCredits(item.unitPrice, currencyMinorUnit, { useGrouping: false }),
      total: formatCredits(toExactCredits(item.unitPrice) * toExactCredits(item.quantity), currencyMinorUnit, {
        useGrouping: false,
      }),
      isFixedFee: item.meterQuantity == null && item.meterCreditsPerUnit == null && item.name === 'PER_SESSION',
      isSessionDuration: item.meterQuantity == null && item.meterCreditsPerUnit == null && item.name === 'PER_MINUTE',
      isOperatingDuration:
        item.meterQuantity == null &&
        item.meterCreditsPerUnit == null &&
        item.name === 'PER_ATTRIBUTABLE_OPERATING_MINUTE',
      isBillingFactor: item.meterQuantity == null && item.meterCreditsPerUnit == null && item.name === 'BILLING_FACTOR',
      isDuration:
        item.allocation == null &&
        item.meterQuantity == null &&
        item.meterCreditsPerUnit == null &&
        (item.name === 'PER_MINUTE' || item.name === 'PER_ATTRIBUTABLE_OPERATING_MINUTE'),
      durationMs: item.durationMs,
      hasDuration: item.durationMs != null,
      durationSeconds: item.durationMs == null ? undefined : secondsFormatter.format(item.durationMs / 1000),
    }));

    const totalCredits = formatCredits(-transaction.amount, currencyMinorUnit, { useGrouping: false });

    const context = {
      ...(await this.getBaseContext(user)),
      resource: {
        id: usage.resource.id,
        name: usage.resource.name,
      },
      usage: receiptUsageContext(usage, roundedMinutes, continues, formatDateTime),
      items,
      totalCredits,
      newBalance: formatCredits(user.creditBalance, currencyMinorUnit, { useGrouping: false }),
    };

    await this.sendEmail(user, EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY, context);
  }

  async sendResourceUsageNoteEmail(
    recipient: NotificationRecipient,
    resource: EmailResourceRef,
    note: { content: string; phase: 'start' | 'end'; authorName: string },
  ) {
    if (!recipient?.email) {
      return;
    }

    const base = await this.getBaseContext(recipient);
    const resourceUrl = `${base.host.frontend}/resources/${resource.id}`;

    const context = {
      ...base,
      resource: {
        id: resource.id,
        name: resource.name,
        url: resourceUrl,
      },
      note: {
        content: note.content,
        isStart: note.phase === 'start',
        authorName: note.authorName,
      },
    };

    await this.sendEmail(recipient, EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED, context);
  }

  async sendResourceTakeoverEmail(
    recipient: NotificationRecipient,
    resource: EmailResourceRef,
    takeover: { actorName: string },
  ) {
    if (!recipient?.email) {
      return;
    }

    const base = await this.getBaseContext(recipient);
    const resourceUrl = `${base.host.frontend}/resources/${resource.id}`;

    const context = {
      ...base,
      resource: {
        id: resource.id,
        name: resource.name,
        url: resourceUrl,
      },
      takeover,
    };

    await this.sendEmail(recipient, EmailTemplateType.RESOURCE_TAKEOVER, context);
  }

  async sendNewMessageEmail(
    recipient: NotificationRecipient,
    message: { conversationId: number; senderName: string; preview: string },
  ) {
    if (!recipient?.email) {
      return;
    }

    const base = await this.getBaseContext(recipient);
    const conversationUrl = `${base.host.frontend}/messages?conversation=${message.conversationId}`;
    const preview = message.preview.length > 200 ? `${message.preview.slice(0, 200).trimEnd()}…` : message.preview;

    const context = {
      ...base,
      message: {
        senderName: message.senderName,
        preview,
        conversationUrl,
      },
    };

    await this.sendEmail(recipient, EmailTemplateType.MESSAGE_RECEIVED, context);
  }

  async sendResourceSessionEndedEmail(
    recipient: NotificationRecipient,
    resource: EmailResourceRef,
    session: { id: number; endedAt: Date | string | null; endedBy: string },
  ) {
    if (!recipient?.email) {
      return;
    }

    const base = await this.getBaseContext(recipient);
    const resourceUrl = `${base.host.frontend}/resources/${resource.id}`;
    const formatDateTime = emailDateTimeFormatter(
      await this.settingsService.resolveLanguage(recipient.locale),
      recipient.dateTimeLocale,
    );

    const context = {
      ...base,
      resource: {
        id: resource.id,
        name: resource.name,
        url: resourceUrl,
      },
      session: {
        id: session.id,
        endedAt: formatDateTime(session.endedAt),
        endedBy: session.endedBy,
      },
    };

    await this.sendEmail(recipient, EmailTemplateType.RESOURCE_SESSION_ENDED, context);
  }

  async sendResourceHealthChangedEmail(
    user: NotificationRecipient,
    resource: EmailResourceRef,
    change: {
      status: ResourceHealthStatus;
      previousStatus: ResourceHealthStatus | null;
      reason: string | null;
      identifier: string;
    },
  ) {
    if (!user?.email) {
      return;
    }

    const base = await this.getBaseContext(user);
    const becameUnhealthy = change.status === ResourceHealthStatus.UNHEALTHY;
    const resourceUrl = `${base.host.frontend}/resources/${resource.id}`;

    const context = {
      ...base,
      resource: {
        id: resource.id,
        name: resource.name,
        url: resourceUrl,
      },
      health: {
        status: change.status,
        previousStatus: change.previousStatus ?? 'unknown',
        reason: change.reason,
        identifier: change.identifier,
        isDegraded: becameUnhealthy,
        headerColor: becameUnhealthy ? '#B91C1C' : '#047857',
      },
    };

    await this.sendEmail(user, EmailTemplateType.RESOURCE_HEALTH_CHANGED, context);
  }

  async sendUserRetrainingEmail(
    user: NotificationRecipient,
    target: { id: number; name: string; isGroup: boolean },
    info: { reason: 'age' | 'inactivity' | null; blocksAccess: boolean },
  ) {
    if (!user?.email) {
      return;
    }

    const base = await this.getBaseContext(user);
    const path = target.isGroup ? 'resource-groups' : 'resources';
    const resourceUrl = `${base.host.frontend}/${path}/${target.id}`;

    const context = {
      ...base,
      resource: {
        id: target.id,
        name: target.name,
        url: resourceUrl,
      },
      retraining: {
        isAge: info.reason === 'age',
        isInactivity: info.reason === 'inactivity',
        blocksAccess: info.blocksAccess,
      },
    };

    await this.sendEmail(user, EmailTemplateType.USER_RETRAINING_REQUIRED, context);
  }

  async sendMaintenanceRequestedEmail(
    recipient: NotificationRecipient,
    resource: EmailResourceRef,
    request: { id: number; reason: string; requestedBy: string },
  ) {
    if (!recipient?.email) {
      return;
    }

    const base = await this.getBaseContext(recipient);
    const resourceUrl = `${base.host.frontend}/resources/${resource.id}`;

    const context = {
      ...base,
      resource: {
        id: resource.id,
        name: resource.name,
        url: resourceUrl,
      },
      request: {
        id: request.id,
        reason: request.reason,
        requestedBy: request.requestedBy,
      },
    };

    await this.sendEmail(recipient, EmailTemplateType.MAINTENANCE_REQUEST_CREATED, context);
  }

  async sendAccessChangeEmail(
    recipient: NotificationRecipient,
    accessChange: { title: string; body: string; url?: string },
  ) {
    const resolvedRecipient = recipient?.email ? recipient : await this.recipients.findById(recipient.id);

    if (!resolvedRecipient?.email) {
      return;
    }

    const base = await this.getBaseContext(resolvedRecipient);
    const url = accessChange.url ? new URL(accessChange.url, base.host.frontend).toString() : undefined;

    const context = {
      ...base,
      accessChange: {
        title: accessChange.title,
        body: accessChange.body,
        url,
      },
    };

    await this.sendEmail(resolvedRecipient, EmailTemplateType.ACCESS_CHANGE, context);
  }

  async sendVerificationEmail(user: NotificationRecipient, verificationToken: string) {
    const url = await this.settingsService.getUrl();
    if (!url) throw new Error('Application URL not configured');
    const verificationUrl = `${url}/verify-email?email=${encodeURIComponent(user.email)}&token=${verificationToken}`;

    const context = { ...(await this.getBaseContext(user)), url: verificationUrl };
    await this.sendEmail(user, EmailTemplateType.VERIFY_EMAIL, context);
  }

  async sendUserInvitationEmail(
    user: NotificationRecipient,
    verificationToken: string,
    transaction?: TransactionScope,
  ) {
    const url = await this.settingsService.getUrl();
    if (!url) throw new Error('Application URL not configured');
    const verificationUrl = `${url}/accept-invitation?email=${encodeURIComponent(
      user.email,
    )}&token=${verificationToken}`;

    const context = { ...(await this.getBaseContext(user)), url: verificationUrl };
    await this.sendEmail(user, EmailTemplateType.USER_INVITATION, context, transaction);
  }

  async sendPasswordResetEmail(user: NotificationRecipient, resetToken: string) {
    await this.sendPasswordLink(EmailTemplateType.RESET_PASSWORD, user, resetToken);
  }

  /** The link of a password reset, for users who did not ask for one: their SSO sign-in was removed. */
  async sendSsoAccessRemovedEmail(user: NotificationRecipient, resetToken: string) {
    await this.sendPasswordLink(EmailTemplateType.SSO_ACCESS_REMOVED, user, resetToken);
  }

  private async sendPasswordLink(type: EmailTemplateType, user: NotificationRecipient, resetToken: string) {
    const url = await this.settingsService.getUrl();
    if (!url) throw new Error('Application URL not configured');
    const resetUrl = `${url}/reset-password?userId=${user.id}&token=${encodeURIComponent(resetToken)}`;
    const context = { ...(await this.getBaseContext(user)), url: resetUrl };
    await this.sendEmail(user, type, context);
  }

  async sendDeleteAccountConfirmationEmail(user: NotificationRecipient, token: string) {
    const url = await this.settingsService.getUrl();
    if (!url) throw new Error('Application URL not configured');
    const confirmUrl = `${url}/confirm-delete-account?email=${encodeURIComponent(
      user.email,
    )}&token=${encodeURIComponent(token)}`;

    const context = { ...(await this.getBaseContext(user)), url: confirmUrl };
    await this.sendEmail(user, EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION, context);
  }

  async sendUsernameChangedEmail(user: NotificationRecipient, previousUsername: string) {
    const base = (await this.getBaseContext(user)) as unknown as {
      user: { username: string; email: string; id: number };
      host: { frontend: string; backend: string };
      url: string;
    };

    const context = {
      ...base,
      user: {
        ...base.user,
        previousUsername,
        newUsername: user.username,
      },
    };

    await this.sendEmail(user, EmailTemplateType.USERNAME_CHANGED, context);
  }

  async sendPasswordChangedEmail(user: NotificationRecipient) {
    const context = await this.getBaseContext(user);
    await this.sendEmail(user, EmailTemplateType.PASSWORD_CHANGED, context);
  }

  protected async convertTemplate(template: EmailTemplateRecord, context: Record<string, unknown>, locale: string) {
    const fallback = await this.settingsService.getDefaultLanguage();
    let requested: string = fallback;
    let originalLocale: string | undefined;
    try {
      const parsed = new Intl.Locale(locale.replace(/_/g, '-'));
      // Intl can discard malformed repeated extension fields. Keep the shared
      // validation contract for English/German before accepting its result.
      const malformedSupportedLocale =
        (parsed.language === 'en' || parsed.language === 'de') && !getSupportedDeviceLanguage(locale);
      if (!malformedSupportedLocale) {
        requested = parsed.toString();
        originalLocale = locale;
      }
    } catch {
      // A malformed preference cannot identify a translation catalog.
    }
    const translationsMap = await this.emailTemplateService.getTranslationsMap(template.type, requested);
    // Existing admin-authored catalogs may retain the user's exact tag spelling.
    if (originalLocale && originalLocale !== requested) {
      const exactMap = await this.emailTemplateService.getExactTranslationsMap(template.type, originalLocale);
      for (const [key, value] of Object.entries(exactMap)) {
        if (value) translationsMap[key] = value;
      }
    }
    const useSystemFallback = !getSupportedDeviceLanguage(requested);
    const fallbackMap = useSystemFallback
      ? await this.emailTemplateService.getTranslationsMap(template.type, fallback)
      : {};

    const tHelper = (key: string, defaultValue: string, options: Handlebars.HelperOptions) => {
      const safeDefault = typeof defaultValue === 'string' ? defaultValue : '';
      const raw = translationsMap[key] || fallbackMap[key] || safeDefault;
      const hash = options?.hash ?? {};
      const result = raw.replace(/\{(\w+(?:\.\w+)*)\}/g, (_: string, name: string) =>
        Object.hasOwn(hash, name) ? Handlebars.escapeExpression(String(hash[name] ?? '')) : `{${name}}`,
      );
      return new Handlebars.SafeString(result);
    };

    const renderOpts = { helpers: { t: tHelper } };
    const subject = Handlebars.compile(template.subject)(context, renderOpts);

    const bodyHtml = await this.emailLayoutService.renderWithTemplate(template);
    const body = Handlebars.compile(bodyHtml)(context, renderOpts);

    return { subject, body };
  }

  async sendEmail(
    user: NotificationRecipient,
    templateType: EmailTemplateKey,
    context: Record<string, unknown>,
    transaction?: TransactionScope,
  ) {
    try {
      const locale = user.locale || (await this.settingsService.getDefaultLanguage());
      const dbTemplate = await this.emailTemplateService.findOne(templateType, transaction);

      const { subject, body } = await this.convertTemplate(dbTemplate, context, locale);
      this.logger.debug(
        `Sending email to: ${user.email} using ${templateType} template with subject: ${dbTemplate.subject}`,
      );
      await this.deliverEmail(user, subject, body, undefined, templateType !== EmailTemplateType.SYSTEM_ALERT);
      this.metricsService.emailSentTotal.inc({ status: 'success' });
      this.logger.debug(`Email sent successfully to: ${user.email}`);
    } catch (error) {
      this.metricsService.emailSentTotal.inc({ status: 'fail' });
      this.logger.error(`Failed to send email to: ${user.email}`, error.stack);
      throw error;
    }
  }

  /** Hands one rendered email to the SMTP transport; system alert emails pass `reportSmtpOutcome = false` (ATT-1164). */
  async deliverEmail(
    user: NotificationRecipient,
    subject: string,
    html: string,
    text?: string,
    reportSmtpOutcome = true,
  ) {
    const { transporter, from } = await this.createTransporter();
    await announcingSmtpOutcome(reportSmtpOutcome ? this.events : undefined, () =>
      this.externalCallTimer.time('smtp', 'send', () =>
        transporter.sendMail({ to: user.email, from, subject, html, ...(text ? { text } : {}), attachments: [LOGO] }),
      ),
    );
    transporter.close?.();
  }

  async getBaseContext(user: NotificationRecipient) {
    const url = await this.settingsService.getUrl();
    if (!url) {
      throw new Error('Application URL not configured');
    }
    return {
      user: {
        username: user.username,
        firstName: user.firstName ?? null,
        lastName: user.lastName ?? null,
        displayName: formatUserDisplayName(user),
        email: user.email,
        id: user.id,
      },
      host: {
        frontend: url,
        backend: url,
        notificationPreferencesUrl: `${url}/account`,
        notificationPreferencesLabel: await notificationPreferencesLabel(this.settingsService, user),
        logoUrl: `cid:${EMAIL_LOGO_CID}`,
      },
      url,
    } as const;
  }

  async assertSmtpConfigured(): Promise<void> {
    await this.createTransporter();
  }

  protected async createTransporter(): Promise<{ transporter: ReturnType<typeof createTransport>; from: string }> {
    const smtpConfig = await this.settingsService.getSmtpConfiguration();
    if (!smtpConfig) {
      throw new Error('SMTP configuration not set');
    }

    const transportOptions = this.settingsService.buildSmtpTransportOptions(smtpConfig);
    const transporter = createTransport(transportOptions);
    return { transporter, from: smtpConfig.from ?? '' };
  }
}
