import type { PluginDataSummaryDto } from '@attraccess/react-query-client';

/** Every protected plugin among `data` has its name typed exactly in `confirmations` (keyed by plugin name). */
export function isProtectedDataConfirmed(
  data: ReadonlyArray<Pick<PluginDataSummaryDto, 'pluginName' | 'protected'>>,
  confirmations: Readonly<Record<string, string>>,
): boolean {
  return data.every(
    (item) => !item.protected || (item.pluginName !== null && confirmations[item.pluginName] === item.pluginName),
  );
}
