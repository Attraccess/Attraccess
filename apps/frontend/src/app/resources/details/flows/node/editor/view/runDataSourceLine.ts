import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { NodeRunData } from '../../../editSession/nodeRunData';
import { formatClockTime } from '../../../editSession/formatClockTime';

/** Where the shown input or output comes from, e.g. "From the test at 14:05"; undefined without run data. */
export function runDataSourceLine(
  runData: Pick<NodeRunData, 'source' | 'at'> | undefined,
  side: 'input' | 'output',
  t: TFunction,
  language: string,
): string | undefined {
  if (!runData?.at) return undefined;
  return t(`nodeEditorView.source.${side}.${runData.source}`, { time: formatClockTime(runData.at, language) });
}
