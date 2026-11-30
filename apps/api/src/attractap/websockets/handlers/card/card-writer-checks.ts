import { ForbiddenException, type Logger } from '@nestjs/common';
import type { CardWriterPolicyService } from '../../card-writer-policy.service';
import { CARD_WRITE_START_ERRORS } from './card-write-errors';

/**
 * How long an armed enrollment or reset waits for its card. The reader gives up after 30 s
 * (firmware ENROLLMENT_TIMEOUT_MS / RESET_TIMEOUT_MS); the margin covers delivery and clock drift.
 */
export const ARMED_CARD_OPERATION_TTL_MS = 30_000 + 30_000;

export const armedTooLongAgo = (armedAt: number | undefined) =>
  armedAt == null || Date.now() - armedAt > ARMED_CARD_OPERATION_TTL_MS;

type WriterPolicy = Pick<CardWriterPolicyService, 'assertAllowed'>;

/** The admin policy as an error code the frontend translates; other failures pass through. */
export async function assertWriterAllowed(policy: WriterPolicy, readerId: number): Promise<void> {
  try {
    await policy.assertAllowed(readerId);
  } catch (error) {
    if (error instanceof ForbiddenException) {
      throw new ForbiddenException(CARD_WRITE_START_ERRORS.READER_NOT_ALLOWED_TO_WRITE_CARDS);
    }
    throw error;
  }
}

/**
 * Checked again when the card arrives: the arming may be stale, or the admin may have taken the
 * reader off the allow-list since. Resolves with the error code for the reader, or null.
 */
export async function refuseCardWrite(
  policy: WriterPolicy,
  logger: Pick<Logger, 'error'>,
  readerId: number | null,
  armedAt: number | undefined,
  expiredError: string,
): Promise<string | null> {
  if (armedTooLongAgo(armedAt)) return expiredError;
  if (readerId == null) return CARD_WRITE_START_ERRORS.READER_NOT_ALLOWED_TO_WRITE_CARDS;
  try {
    await policy.assertAllowed(readerId);
    return null;
  } catch (error) {
    if (!(error instanceof ForbiddenException)) {
      logger.error(`Card writer policy check failed for reader ${readerId}`, error);
    }
    return CARD_WRITE_START_ERRORS.READER_NOT_ALLOWED_TO_WRITE_CARDS;
  }
}
