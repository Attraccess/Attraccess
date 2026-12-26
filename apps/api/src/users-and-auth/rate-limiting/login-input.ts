import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';

const CREDENTIAL_FIELDS = ['username', 'password'] as const;
const TEXT_FIELDS = [...CREDENTIAL_FIELDS, 'twoFactorCode', 'recoveryCode'] as const;

/**
 * Sign-in reads its credentials from the request body only, and every field is text. Missing or empty credentials are
 * left to Passport. Shared by the guard and the strategy, so both always look at the same credentials.
 */
export function assertLoginInput(request: Pick<Request, 'body' | 'query'>): void {
  const query = request.query ?? {};
  if (CREDENTIAL_FIELDS.some((field) => query[field] !== undefined)) {
    throw new BadRequestException('Username and password must be sent in the request body');
  }
  const body = (request.body ?? {}) as Record<string, unknown>;
  const invalid = TEXT_FIELDS.find((field) => body[field] != null && typeof body[field] !== 'string');
  if (invalid) throw new BadRequestException(`${invalid} must be a string`);
}
