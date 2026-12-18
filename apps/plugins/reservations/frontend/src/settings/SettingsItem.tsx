import { Button, StatusAlert, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import type { ReactNode } from 'react';
import { ReservationsApiError } from '../api';
import { useReservationsTranslations } from '../i18n';
import { describeError } from '../lib/errors';
import type { ResourceSettingsValues } from '../lib/types';
import type { SettingsField } from './settingsValues';
import { useSettingsItem } from './useSettingsItem';

/** What an entry's editor gets: the current values of its fields, a setter, and what the form knows about them. */
export interface SettingsItemApi<F extends SettingsField> {
  values: ResourceSettingsValues;
  set: <K extends F>(key: K, value: ResourceSettingsValues[K]) => void;
  errors: Record<string, string>;
  isDoor: boolean;
}

interface Props<F extends SettingsField> {
  resourceId: number;
  /** The settings this entry edits and saves. */
  fields: readonly F[];
  /** Ask before saving a switch-off of reservations while bookings are ahead. */
  guardDisable?: boolean;
  testId: string;
  /** A heading above the entry, for the stacked form of hosts without a settings directory. */
  title?: string;
  children: (api: SettingsItemApi<F>) => ReactNode;
}

/**
 * One editor of the reservation settings with its own Save button, which is enabled only when this entry has valid
 * changes. Renders nothing for users who do not manage the resource.
 */
export function SettingsItem<F extends SettingsField>({
  resourceId,
  fields,
  guardDisable,
  testId,
  title,
  children,
}: Readonly<Props<F>>) {
  const { t } = useReservationsTranslations();
  const item = useSettingsItem(resourceId, fields, guardDisable);
  const { query, values } = item;
  const heading = title ? <h3 className="rv:text-base rv:font-semibold">{title}</h3> : null;

  // Users who do not manage the resource get nothing at all; any other failure is shown with a retry.
  if (query.error instanceof ReservationsApiError && query.error.status === 403) return null;
  if (query.isError) {
    return (
      <div className="rv:flex rv:flex-col rv:items-start rv:gap-2" data-cy="reservations-settings-load-error">
        {heading}
        <StatusAlert status="danger" title={t('settings.loadFailed')}>
          {describeError(query.error, t)}
        </StatusAlert>
        <Button size="sm" variant="secondary" onPress={() => void query.refetch()}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  if (!values) {
    return (
      <div className="rv:flex rv:justify-center rv:py-4" data-cy="reservations-settings-loading">
        <Spinner size="sm" aria-label={t('common.loading')} />
      </div>
    );
  }

  return (
    <div className="rv:flex rv:flex-col rv:gap-6" data-cy={testId}>
      {heading}
      {children({ values, set: item.set, errors: item.errors, isDoor: item.isDoor })}
      <div>
        <Button
          variant="primary"
          isDisabled={item.invalid || !item.dirty}
          isPending={item.isSaving}
          onPress={() => void item.checkAndSave()}
          data-cy={`${testId}-save`}
        >
          {t('common.save')}
        </Button>
      </div>
      <StatusDialog
        isOpen={item.confirmDisable !== null}
        onClose={item.cancelDisable}
        status="warning"
        title={t('settings.disableWarning.title')}
        action={{
          label: t('settings.disableWarning.confirm', { count: item.confirmDisable ?? 0 }),
          onPress: item.confirmAndSave,
          isPending: item.isSaving,
        }}
        data-cy="reservations-disable-dialog"
      >
        {t('settings.disableWarning.body', { count: item.confirmDisable ?? 0 })}
      </StatusDialog>
      <StatusDialog
        isOpen={item.success !== null}
        onClose={item.closeSuccess}
        status="success"
        title={t('settings.saved.title')}
        data-cy="reservations-settings-saved"
      >
        {item.success ? t('settings.saved.bodyCancelled', { count: item.success }) : t('settings.saved.body')}
      </StatusDialog>
      <StatusDialog isOpen={item.error !== null} onClose={item.closeError} status="error" title={t('settings.failed')}>
        {item.error ?? ''}
      </StatusDialog>
    </div>
  );
}
