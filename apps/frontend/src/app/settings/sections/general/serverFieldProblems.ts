import type { ServerSettingsDto } from '@attraccess/react-query-client';
import { isWithinLimits } from '../../serverSettings';
import { isHttpUrl } from '../../../../utils/isHttpUrl';

export type ServerField = 'frontendUrl' | 'maxFileSizeBytes' | 'imageCacheMaxAgeDays';

/** The server fields of Settings → General the API would refuse. */
export function serverFieldProblems(server: Pick<ServerSettingsDto, ServerField>): ServerField[] {
  const problems: ServerField[] = [];
  if (server.frontendUrl && !isHttpUrl(server.frontendUrl)) problems.push('frontendUrl');
  for (const key of ['maxFileSizeBytes', 'imageCacheMaxAgeDays'] as const) {
    if (!isWithinLimits(key, server[key])) problems.push(key);
  }
  return problems;
}
