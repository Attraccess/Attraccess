import { ForbiddenException } from '@nestjs/common';
import { LicenseRefusalBody, LicenseRefusalCode } from '@attraccess/application-models';
import type { LicenseError } from './license.service';

const DESCRIPTIONS: Record<LicenseRefusalCode, (error: LicenseError) => string> = {
  [LicenseRefusalCode.KeyNotConfigured]: () =>
    'No license key is set up, so the license blocks this action. Add a license key in the settings.',
  [LicenseRefusalCode.NotValid]: () =>
    'The license key is not valid or could not be checked, so the license blocks this action. Check the license keys in the settings.',
  [LicenseRefusalCode.ModuleMissing]: (error) =>
    `The license does not include the module(s) ${(error.modules ?? []).join(', ')}, so it blocks this action.`,
  [LicenseRefusalCode.ModuleDisabled]: (error) =>
    `The module(s) ${(error.modules ?? []).join(', ')} are switched off in the settings, so this action is not available.`,
  [LicenseRefusalCode.UsageLimitReached]: (error) =>
    `The license's limit of ${(error.usageLimits ?? []).join(', ')} is reached, so it blocks this action.`,
};

/** Builds the 403 body of a license refusal. Only the code, an English sentence and the module and limit names. */
export function licenseRefusalBody(error: LicenseError): LicenseRefusalBody {
  return {
    statusCode: 403,
    error: 'Forbidden',
    code: error.code,
    message: error.code,
    description: DESCRIPTIONS[error.code](error),
    ...(error.modules?.length ? { modules: [...error.modules] } : {}),
    ...(error.usageLimits?.length ? { usageLimits: [...error.usageLimits] } : {}),
  };
}

/**
 * 403 for an action the license refuses. `message` and `code` are the stable {@link LicenseRefusalCode} (the frontend
 * translates it); `description` is an English sentence for API and MCP clients. The key, its id and the verifier's
 * reason stay in the server log.
 */
export class LicenseRefusedException extends ForbiddenException {
  constructor(error: LicenseError) {
    super(licenseRefusalBody(error));
  }
}

/** OpenAPI description of a 403 that the license can cause, for `@ApiResponse`. */
export const LICENSE_REFUSAL_RESPONSE_DESCRIPTION = `The license refuses the action: \`code\` is one of ${Object.values(
  LicenseRefusalCode,
)
  .map((code) => `\`${code}\``)
  .join(', ')}, with \`modules\` or \`usageLimits\` naming what is missing or reached`;
