import type { EventEmitter2 } from '@nestjs/event-emitter';

/** Error codes of a failure to reach or use the SMTP server, as opposed to a refusal of one message or recipient. */
export const SMTP_TRANSPORT_ERROR_CODES = new Set([
  'EAUTH',
  'ENOAUTH',
  'ECONNECTION',
  'ETIMEDOUT',
  'ESOCKET',
  'ETLS',
  'EDNS',
  'EPROTOCOL',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/**
 * The SMTP server took an email (`ok`), or could not be reached or used (`code`, a transport error code). A refused
 * message or recipient, or a missing configuration, emits nothing (ATT-1164).
 */
export class SmtpDeliveryOutcomeEvent {
  static readonly EVENT_NAME = 'email.smtp.delivery';

  constructor(
    public readonly ok: boolean,
    public readonly code?: string,
  ) {}

  /** The event for a failed send, or null when the failure is not one of the SMTP transport. */
  static forError(error: unknown): SmtpDeliveryOutcomeEvent | null {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && SMTP_TRANSPORT_ERROR_CODES.has(code)
      ? new SmtpDeliveryOutcomeEvent(false, code)
      : null;
  }
}

/** Runs one send and tells the listeners (if any) whether the SMTP server could be used; rethrows a failure. */
export async function announcingSmtpOutcome<T>(events: EventEmitter2 | undefined, send: () => Promise<T>): Promise<T> {
  try {
    const result = await send();
    events?.emit(SmtpDeliveryOutcomeEvent.EVENT_NAME, new SmtpDeliveryOutcomeEvent(true));
    return result;
  } catch (error) {
    const outcome = SmtpDeliveryOutcomeEvent.forError(error);
    if (outcome) events?.emit(SmtpDeliveryOutcomeEvent.EVENT_NAME, outcome);
    throw error;
  }
}

/** The SMTP settings were saved: an open SMTP alert is resolved and the next send decides again. */
export class SmtpSettingsChangedEvent {
  static readonly EVENT_NAME = 'settings.smtp.changed';
}
