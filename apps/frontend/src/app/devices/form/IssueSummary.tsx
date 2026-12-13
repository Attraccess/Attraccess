import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { issuePlace } from './issuePlace';
import { issueText, type DeviceIssue } from './issues';
import type { DeviceDraft } from './model/draft';
import { useFormTranslations } from './useFormTranslations';

interface IssueSummaryProps {
  issues: readonly DeviceIssue[];
  draft: DeviceDraft;
}

/** What is wrong, next to the button that was pressed: the fields may be far up the page. */
export function IssueSummary({ issues, draft }: Readonly<IssueSummaryProps>) {
  const { t, language } = useFormTranslations();
  // The values for trying an action are not part of the device.
  const shown = issues.filter(({ path }) => !path.startsWith('arguments.'));
  return (
    <div role="alert">
      {shown.length > 0 && (
        <StatusAlert status="danger" title={t('issues.title')} data-cy="device-issues">
          <ul className="list-disc pl-5">
            {shown.map((issue) => (
              <li key={`${issue.path}/${issue.message}`} className="wrap-anywhere">
                {t('issues.item', { place: issuePlace(issue.path, draft, t), message: issueText(issue, language) })}
              </li>
            ))}
          </ul>
        </StatusAlert>
      )}
    </div>
  );
}
