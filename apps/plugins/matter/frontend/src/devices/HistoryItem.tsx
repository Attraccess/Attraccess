import { DateTimeDisplay } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { HistoryEntryView } from './api';
import { historyText, showsFailed } from './historyFormat';

/**
 * One Actuation History entry. The time is the device's own when it has a clock. The origin says where an actuation
 * came from (another fabric, the keypad, an Attraccess command); it never names a user who did not act.
 */
export function HistoryItem({ entry, showSubject }: Readonly<{ entry: HistoryEntryView; showSubject: boolean }>) {
  const { t, tExists } = useMatterTranslations();
  return (
    <li
      className="mt:flex mt:flex-wrap mt:items-center mt:gap-x-3 mt:gap-y-1 mt:text-sm"
      data-cy="matter-history-entry"
      data-action={entry.action}
    >
      <span className="mt:text-muted">
        <DateTimeDisplay date={entry.deviceTimestamp ?? entry.at} />
      </span>
      <span className="mt:font-medium">{historyText(t, tExists, entry)}</span>
      {showSubject && typeof entry.details.subjectLabel === 'string' && (
        <span className="mt:text-muted" data-cy="matter-history-subject">
          {entry.details.subjectLabel}
        </span>
      )}
      {showsFailed(entry) && (
        <Chip size="sm" variant="soft" color="danger">
          {t('devices.history.failed')}
        </Chip>
      )}
      {entry.origin && entry.origin !== 'device' && (
        <Chip size="sm" variant="soft" data-cy="matter-history-origin">
          {t(`devices.history.origin.${entry.origin}`)}
        </Chip>
      )}
      {entry.observation === 'recovered' && (
        <Chip size="sm" variant="soft" color="warning" data-cy="matter-history-recovered">
          {t('devices.history.recovered')}
        </Chip>
      )}
      {entry.category === 'operational' && (
        <Chip size="sm" variant="soft" data-cy="matter-history-operational">
          {t('devices.history.operational')}
        </Chip>
      )}
    </li>
  );
}
