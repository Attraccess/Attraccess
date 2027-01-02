import { Button } from '@attraccess/plugins-frontend-ui';
import type { ConfigurationRevisionEntry, ConfigurationValidationError } from '../api/client';
import { useWagoTranslations } from '../i18n';
import type { ReactNode } from 'react';
import { configurationNames, pathLabel, readMetadata } from './model';

interface RevisionRowProps {
  revision: ConfigurationRevisionEntry;
  date: ReactNode;
  isDisabled: boolean;
  onRestore: () => void;
}

/** One version of the history: its number and state, its date and, when rejected, why. */
export function RevisionRow({ revision, date, isDisabled, onRestore }: RevisionRowProps) {
  const { t, tBackendMessage, tValidationMessage } = useWagoTranslations();
  const rejected = revision.state === 'rejected';

  const reason = () => {
    try {
      const errors = JSON.parse(revision.rejectionErrors ?? '') as ConfigurationValidationError[];
      const snapshot = JSON.parse(revision.snapshot ?? '');
      const names = readMetadata(revision.presetProvenance ?? null).names;
      const labels = configurationNames(snapshot, names, t, tBackendMessage);
      return errors
        .map((error) => `${pathLabel(error.path, snapshot, labels, t)}: ${tValidationMessage(error.message, names)}`)
        .join('; ');
    } catch {
      return t('revisions.rejectedUnreadable');
    }
  };

  return (
    <li className="wg:flex wg:items-center wg:justify-between wg:gap-3 wg:py-3 wg:first:pt-0 wg:last:pb-0">
      <div className="wg:min-w-0">
        <p>
          <strong>{t('revisions.revision', { revision: revision.revision })}</strong>
          {revision.active && ` · ${t('revisions.active')}`}
          {rejected && ` · ${t('revisions.rejected')}`}
        </p>
        <p className="wg:break-words wg:text-sm wg:text-muted">
          {date}
          {rejected && ` · ${reason()}`}
        </p>
      </div>
      {!revision.active && (
        <Button
          variant="secondary"
          size="sm"
          isDisabled={isDisabled}
          aria-label={t('revisions.restoreLabel', { revision: revision.revision })}
          onPress={onRestore}
        >
          {t('revisions.restore')}
        </Button>
      )}
    </li>
  );
}
