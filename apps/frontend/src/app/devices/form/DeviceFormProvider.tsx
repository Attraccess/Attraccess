import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { useCallback, useMemo, type ReactNode } from 'react';
import type { DeviceKindApi } from './deviceKindApi';
import { DeviceFormContext } from './DeviceFormContext';
import { issueText, type DeviceIssue } from './issues';
import { useFormTranslations } from './useFormTranslations';

interface DeviceFormProviderProps {
  provider: CustomDeviceProviderKey;
  api: DeviceKindApi;
  deviceId: string | undefined;
  deviceName: string;
  definition: () => Record<string, unknown>;
  issues: readonly DeviceIssue[];
  onIssuesChange: (change: (issues: readonly DeviceIssue[]) => readonly DeviceIssue[]) => void;
  children: ReactNode;
}

export function DeviceFormProvider(props: Readonly<DeviceFormProviderProps>) {
  const { provider, api, deviceId, deviceName, definition, issues, onIssuesChange, children } = props;
  const { language } = useFormTranslations();
  const clearIssue = useCallback(
    (path: string) =>
      onIssuesChange((all) => (all.some((issue) => issue.path === path) ? all.filter((i) => i.path !== path) : all)),
    [onIssuesChange],
  );
  const showIssues = useCallback((next: readonly DeviceIssue[]) => onIssuesChange(() => next), [onIssuesChange]);
  const clearIssues = useCallback(() => showIssues([]), [showIssues]);

  const value = useMemo(
    () => ({
      provider,
      api,
      deviceId,
      deviceName,
      definition,
      issueAt: (path: string) => {
        const issue = issues.find((item) => item.path === path);
        return issue && issueText(issue, language);
      },
      hasIssueIn: (path: string) => issues.some((issue) => issue.path === path || issue.path.startsWith(`${path}.`)),
      clearIssue,
      clearIssues,
      showIssues,
    }),
    [provider, api, deviceId, deviceName, definition, issues, language, clearIssue, clearIssues, showIssues],
  );
  return <DeviceFormContext value={value}>{children}</DeviceFormContext>;
}
