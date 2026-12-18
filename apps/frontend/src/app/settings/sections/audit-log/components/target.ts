import { AuditEntryDto } from '@attraccess/react-query-client';
import { auditLabel } from './auditLabel';
import { TFunction } from '@attraccess/plugins-frontend-ui';

/** There is one plugin system, and an HTTP or MQTT device has an ID that is no number: theirs says nothing to anybody. */
export const hasRecordNumber = ({ subjectType }: AuditEntryDto): boolean =>
  subjectType !== 'plugin-system' && subjectType !== 'custom-device';

export function target(entry: AuditEntryDto, t: TFunction) {
  if (entry.subjectType === 'setting' && typeof entry.details.settingKey === 'string')
    return auditLabel('settingNames', entry.details.settingKey, t);
  return (
    (entry.subjectLabel &&
      `${entry.subjectLabel}${entry.subjectLabelSource === 'current' ? ` (${t('currentNameShort')})` : ''}`) ||
    (entry.subjectId === null
      ? t('noTarget')
      : `${auditLabel('targets', entry.subjectType, t)}${hasRecordNumber(entry) ? ` #${entry.subjectId}` : ''}`)
  );
}
