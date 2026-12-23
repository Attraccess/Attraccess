import type { ServerSettingsDto } from '@attraccess/react-query-client';
import { isWithinLimits } from '../../serverSettings';
import { isHttpUrl } from '../../../../utils/isHttpUrl';

export type ServerField = 'frontendUrl' | 'maxFileSizeBytes' | 'imageCacheMaxAgeDays';

/**
 * The edited server fields of Settings → General the API would refuse. Only those: a value copied from an earlier version
 * may lie outside the limits and must not block other changes.
 */
export function serverFieldProblems(changes: Partial<Pick<ServerSettingsDto, ServerField>>): ServerField[] {
  const problems: ServerField[] = [];
  if (changes.frontendUrl && !isHttpUrl(changes.frontendUrl)) problems.push('frontendUrl');
  for (const key of ['maxFileSizeBytes', 'imageCacheMaxAgeDays'] as const) {
    const value = changes[key];
    if (value !== undefined && !isWithinLimits(key, value)) problems.push(key);
  }
  return problems;
}
