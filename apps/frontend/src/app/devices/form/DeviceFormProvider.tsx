import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { useCallback, useMemo, type ReactNode } from 'react';
import { DeviceFormContext } from './DeviceFormContext';
import { issueText, type DeviceIssue } from './issues';
import type { DeviceDraft } from './model/draft';
import { LiveSamplesProvider } from './samples/LiveSamplesProvider';
import { useFormTranslations } from './useFormTranslations';

interface DeviceFormProviderProps {
  kind: CustomDeviceProviderKey;
  deviceId: string | undefined;
  draft: DeviceDraft;
  onChange: (change: (draft: DeviceDraft) => DeviceDraft) => void;
  issues: readonly DeviceIssue[];
  onIssuesChange: (change: (issues: readonly DeviceIssue[]) => readonly DeviceIssue[]) => void;
  children: ReactNode;
}

export function DeviceFormProvider(props: Readonly<DeviceFormProviderProps>) {
  const { kind, deviceId, draft, onChange, issues, onIssuesChange, children } = props;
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
      kind,
      draft,
      change: onChange,
      deviceId,
      issueAt: (path: string) => {
        const issue = issues.find((item) => item.path === path);
        return issue && issueText(issue, language);
      },
      hasIssueIn: (path: string) => issues.some((issue) => issue.path === path || issue.path.startsWith(`${path}.`)),
      clearIssue,
      clearIssues,
      showIssues,
    }),
    [kind, draft, onChange, deviceId, issues, language, clearIssue, clearIssues, showIssues],
  );
  return (
    <DeviceFormContext value={value}>
      {/* Only an MQTT device hears messages to suggest from; an HTTP device's fields stay plain. */}
      {kind === 'mqtt' ? (
        <LiveSamplesProvider connections={draft.connections}>{children}</LiveSamplesProvider>
      ) : (
        children
      )}
    </DeviceFormContext>
  );
}
