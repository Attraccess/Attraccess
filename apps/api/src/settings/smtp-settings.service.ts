import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SmtpSettingsChangedEvent } from '../email/smtp-delivery-outcome.event';

import SMTPTransport from 'nodemailer/lib/smtp-transport';

import { SmtpServiceType, SmtpSettingsDto } from './dto/smtp-settings.dto';

import { UpdateSmtpSettingsDto } from './dto/update-smtp-settings.dto';

import { SettingsStoreService } from './settings-store.service';
import { createTransport } from 'nodemailer';

import { SMTP_KEYS, SMTP_PARENT } from './constants';
import { classifySmtpFailure, SmtpCheckFailedException, smtpErrorCode } from './smtp-failure';

export type SmtpSettingsInternal = {
  service: SmtpServiceType | null;
  host: string | null;
  port: number | null;
  secure: boolean | null;
  user: string | null;
  pass: string | null;
  from: string | null;
  passConfigured: boolean;
};

export const SMTP_VERIFY_TIMEOUT_MS = 10_000;
/** Together with {@link SMTP_VERIFY_TIMEOUT_MS} the longest a check of the mail server takes. */
export const SMTP_CHECK_SEND_TIMEOUT_MS = 15_000;

/** nodemailer's own limits run to minutes, and would leave the connection of an abandoned check open that long. */
const SMTP_CHECK_TIMEOUTS = {
  dnsTimeout: SMTP_VERIFY_TIMEOUT_MS,
  connectionTimeout: SMTP_VERIFY_TIMEOUT_MS,
  greetingTimeout: SMTP_VERIFY_TIMEOUT_MS,
  socketTimeout: SMTP_CHECK_SEND_TIMEOUT_MS,
};

export interface SmtpCheckMail {
  /** A string is parsed and can name several recipients; an object is taken as the one address it is. */
  to: string | { name: string; address: string };
  subject: string;
  text: string;
}

export const SMTP_ERROR_MESSAGES: Record<string, string> = {
  ECONNREFUSED: 'Could not connect to the SMTP server. Verify the host and port are correct and the server is running.',
  ENOTFOUND: 'DNS lookup failed for the SMTP host. Verify the hostname is correct.',
  ETIMEDOUT: 'Connection to the SMTP server timed out. Verify the host, port, and firewall settings.',
  ESOCKET: 'TLS/SSL error connecting to the SMTP server. Check the secure setting and port configuration.',
  ETLS: 'TLS/SSL error connecting to the SMTP server. Check the secure setting and port configuration.',
  ECONNRESET: 'Connection to the SMTP server was reset. This may indicate a TLS configuration issue.',
  EDNS: 'DNS resolution failed for the SMTP host. Verify the hostname is correct.',
  EAI_AGAIN: 'Temporary DNS resolution failure. Please try again.',
  EENVELOPE: 'Invalid envelope: check the FROM address format.',
  EMESSAGE: 'Failed to send test email. The server rejected the message.',
};

export const SMTP_CONFIGURATION_INCOMPLETE = 'SMTP configuration is incomplete';

@Injectable()
export class SmtpSettingsService {
  constructor(
    protected readonly settingsStore: SettingsStoreService,
    @Optional() protected readonly events?: EventEmitter2,
  ) {}

  protected readonly logger = new Logger(SmtpSettingsService.name);

  async getSettings(): Promise<SmtpSettingsDto> {
    const smtp = await this.getInternalSettings();
    return {
      service: smtp.service,
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      user: smtp.user,
      from: smtp.from,
      passConfigured: smtp.passConfigured,
    };
  }

  async updateSettings(update: UpdateSmtpSettingsDto): Promise<void> {
    const merged = await this.mergeWithCurrentSettings(update);
    await this.verifySmtpConnection(merged, {
      to: merged.from ?? '',
      subject: 'Attraccess SMTP Configuration Test',
      text: 'This is an automated test email to verify your SMTP configuration. If you received this email, your SMTP settings are working correctly.',
    });
    await this.persistSettings(update);
    this.events?.emit(SmtpSettingsChangedEvent.EVENT_NAME, new SmtpSettingsChangedEvent());
  }

  /** Sends `mail` with the given settings, completed by the stored ones like {@link updateSettings}. Stores nothing. */
  async sendCheckMail(update: UpdateSmtpSettingsDto, mail: SmtpCheckMail): Promise<void> {
    await this.verifySmtpConnection(await this.mergeWithCurrentSettings(update), mail);
  }

  buildTransportOptions(config: SmtpSettingsInternal): SMTPTransport.Options {
    const auth = config.user || config.pass ? { user: config.user ?? '', pass: config.pass ?? '' } : undefined;

    if (config.service === SmtpServiceType.Outlook365) {
      return { service: 'Outlook365', auth };
    }

    return {
      host: config.host ?? undefined,
      port: config.port ?? undefined,
      secure: config.secure ?? false,
      auth,
    };
  }

  async getConfiguration(): Promise<SmtpSettingsInternal | null> {
    const smtp = await this.getInternalSettings();
    if (!smtp.service) {
      return null;
    }

    if (smtp.service === SmtpServiceType.SMTP) {
      if (!smtp.host || !smtp.port || !smtp.from) {
        throw new BadRequestException(SMTP_CONFIGURATION_INCOMPLETE);
      }
    }

    if (smtp.service === SmtpServiceType.Outlook365) {
      if (!smtp.from) {
        throw new BadRequestException(SMTP_CONFIGURATION_INCOMPLETE);
      }
    }

    if (smtp.pass && !smtp.user) {
      throw new BadRequestException(SMTP_CONFIGURATION_INCOMPLETE);
    }

    return smtp;
  }

  protected async verifySmtpConnection(config: SmtpSettingsInternal, mail: SmtpCheckMail): Promise<void> {
    const transportOptions = this.buildTransportOptions(config);
    const transporter = createTransport({ ...transportOptions, ...SMTP_CHECK_TIMEOUTS });
    let phase: 'verify' | 'sendMail' = 'verify';

    try {
      await new Promise<void>((resolve, reject) => {
        const timeoutId = setTimeout(
          () => reject(Object.assign(new Error('SMTP verification timed out'), { code: 'ETIMEDOUT' })),
          SMTP_VERIFY_TIMEOUT_MS,
        );

        transporter
          .verify()
          .then(() => {
            clearTimeout(timeoutId);
            resolve();
          })
          .catch((err) => {
            clearTimeout(timeoutId);
            reject(err);
          });
      });

      phase = 'sendMail';
      await transporter.sendMail({
        from: config.from ?? '',
        ...mail,
        signal: AbortSignal.timeout(SMTP_CHECK_SEND_TIMEOUT_MS),
      });
    } catch (error) {
      const prefix =
        phase === 'verify'
          ? 'SMTP connection verification failed'
          : 'SMTP verification succeeded but sending a test email failed';
      throw this.buildSmtpError(prefix, error, transportOptions);
    } finally {
      if (typeof transporter.close === 'function') {
        transporter.close();
      }
    }
  }

  protected buildSmtpError(
    prefix: string,
    error: unknown,
    transportOptions: SMTPTransport.Options,
  ): SmtpCheckFailedException {
    const err = error instanceof Error ? error : new Error(String(error));
    const code = smtpErrorCode(error);
    const responseCode = (err as { responseCode?: number }).responseCode;

    let detail: string;
    if (code && SMTP_ERROR_MESSAGES[code]) {
      detail = SMTP_ERROR_MESSAGES[code];
    } else if (responseCode === 535 || (err.message && /auth/i.test(err.message))) {
      detail = 'SMTP authentication failed. Verify your username and password.';
    } else {
      detail = err.message || 'Unknown error';
    }

    this.logger.warn(`${prefix}: [${code ?? responseCode ?? 'UNKNOWN'}] ${err.message}`);
    return new SmtpCheckFailedException(
      classifySmtpFailure(error, { port: Number(transportOptions.port), secure: transportOptions.secure }),
      `${prefix}: ${detail}`,
    );
  }

  protected async mergeWithCurrentSettings(update: UpdateSmtpSettingsDto): Promise<SmtpSettingsInternal> {
    const current = await this.getInternalSettings();

    return {
      service: Object.prototype.hasOwnProperty.call(update, 'service') ? update.service : current.service,
      host: Object.prototype.hasOwnProperty.call(update, 'host') ? (update.host ?? null) : current.host,
      port: Object.prototype.hasOwnProperty.call(update, 'port') ? (update.port ?? null) : current.port,
      secure: Object.prototype.hasOwnProperty.call(update, 'secure') ? (update.secure ?? null) : current.secure,
      user: Object.prototype.hasOwnProperty.call(update, 'user') ? (update.user ?? null) : current.user,
      pass: Object.prototype.hasOwnProperty.call(update, 'pass') ? (update.pass ?? null) : current.pass,
      from: Object.prototype.hasOwnProperty.call(update, 'from') ? (update.from ?? null) : current.from,
      passConfigured: Object.prototype.hasOwnProperty.call(update, 'pass') ? !!update.pass : current.passConfigured,
    };
  }

  protected async persistSettings(update: UpdateSmtpSettingsDto): Promise<void> {
    if (Object.prototype.hasOwnProperty.call(update, 'service')) {
      await this.settingsStore.setPlainSetting(SMTP_PARENT, SMTP_KEYS.service, update.service);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'host')) {
      await this.settingsStore.setPlainSetting(SMTP_PARENT, SMTP_KEYS.host, update.host ?? null);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'port')) {
      const portValue = update.port ?? null;
      await this.settingsStore.setPlainSetting(
        SMTP_PARENT,
        SMTP_KEYS.port,
        portValue === null ? null : String(portValue),
      );
    }
    if (Object.prototype.hasOwnProperty.call(update, 'secure')) {
      const secureValue = update.secure ?? null;
      await this.settingsStore.setPlainSetting(
        SMTP_PARENT,
        SMTP_KEYS.secure,
        secureValue === null ? null : String(secureValue),
      );
    }
    if (Object.prototype.hasOwnProperty.call(update, 'user')) {
      await this.settingsStore.setPlainSetting(SMTP_PARENT, SMTP_KEYS.user, update.user ?? null);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'pass')) {
      await this.settingsStore.setSecretSetting(SMTP_PARENT, SMTP_KEYS.pass, update.pass ?? null);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'from')) {
      await this.settingsStore.setPlainSetting(SMTP_PARENT, SMTP_KEYS.from, update.from ?? null);
    }
  }

  protected async getInternalSettings(): Promise<SmtpSettingsInternal> {
    const serviceRaw = await this.settingsStore.getPlainSetting(SMTP_PARENT, SMTP_KEYS.service);
    const service = this.normalizeService(serviceRaw);

    const [host, portRaw, secureRaw, user, from, pass] = await Promise.all([
      this.settingsStore.getPlainSetting(SMTP_PARENT, SMTP_KEYS.host),
      this.settingsStore.getPlainSetting(SMTP_PARENT, SMTP_KEYS.port),
      this.settingsStore.getPlainSetting(SMTP_PARENT, SMTP_KEYS.secure),
      this.settingsStore.getPlainSetting(SMTP_PARENT, SMTP_KEYS.user),
      this.settingsStore.getPlainSetting(SMTP_PARENT, SMTP_KEYS.from),
      this.settingsStore.getSecretSetting(SMTP_PARENT, SMTP_KEYS.pass),
    ]);

    return {
      service,
      host,
      port: this.parseNumber(portRaw),
      secure: this.parseBoolean(secureRaw),
      user,
      from,
      pass: pass.value,
      passConfigured: pass.configured,
    };
  }

  protected normalizeService(value: string | null): SmtpServiceType | null {
    if (!value) {
      return null;
    }
    const normalized = value.trim() as SmtpServiceType;
    return Object.values(SmtpServiceType).includes(normalized) ? normalized : null;
  }

  protected parseBoolean(value: string | null): boolean | null {
    if (value === null) {
      return null;
    }
    const normalized = value.toString().trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
    return null;
  }

  protected parseNumber(value: string | null): number | null {
    if (!value) {
      return null;
    }
    const parsed = Number(value);
    if (Number.isNaN(parsed) || parsed <= 0) {
      return null;
    }
    return parsed;
  }
}
