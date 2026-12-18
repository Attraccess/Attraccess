import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { issuePlace, type NamedItems } from './issuePlace';
import { issueText, type DeviceIssue } from './issues';
import { useFormTranslations } from './useFormTranslations';

interface IssueSummaryProps {
  issues: readonly DeviceIssue[];
  /** The draft as it stands, whose items name the places. */
  items: NamedItems;
}

/** What is wrong, next to the button that was pressed: the fields may be far up the page. */
export function IssueSummary({ issues, items }: Readonly<IssueSummaryProps>) {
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
                {t('issues.item', {
                  place: issuePlace(issue.path, items, t),
                  message: issueText(issue, language),
                })}
              </li>
            ))}
          </ul>
        </StatusAlert>
      )}
    </div>
  );
}
