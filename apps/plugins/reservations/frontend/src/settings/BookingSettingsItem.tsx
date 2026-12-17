import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import type { WhoCanBook } from '../lib/types';
import { SelectField } from '../shared/SelectField';
import { SettingsItem } from './SettingsItem';

const FIELDS = ['enabled', 'approvalRequired', 'whoCanBook', 'checkInEnabled'] as const;

/** Whether the resource takes reservations, who may book and whether bookings need approval or check-in. */
export function BookingSettingsItem({ resourceId, title }: Readonly<{ resourceId: number; title?: string }>) {
  const { t } = useReservationsTranslations();
  const whoOptions = (['can-start', 'managers-only', 'any-user'] as const).map((key) => ({
    key,
    label: t(`settings.whoCanBook.${key}`),
  }));
  return (
    <SettingsItem
      resourceId={resourceId}
      title={title}
      fields={FIELDS}
      guardDisable
      testId="reservations-settings-booking"
    >
      {({ values, set, isDoor }) => (
        <div className="rv:flex rv:flex-col rv:gap-3">
          <LabeledSwitch
            isSelected={values.enabled}
            onChange={(value) => set('enabled', value)}
            data-cy="reservations-setting-enabled"
          >
            {t('settings.enabled')}
          </LabeledSwitch>
          <LabeledSwitch isSelected={values.approvalRequired} onChange={(value) => set('approvalRequired', value)}>
            {t('settings.approvalRequired')}
          </LabeledSwitch>
          <SelectField
            label={t('settings.whoCanBook.label')}
            value={values.whoCanBook}
            onChange={(key) => set('whoCanBook', key as WhoCanBook)}
            options={whoOptions}
          />
          {!isDoor && (
            <LabeledSwitch isSelected={values.checkInEnabled} onChange={(value) => set('checkInEnabled', value)}>
              {t('settings.checkInEnabled')}
            </LabeledSwitch>
          )}
        </div>
      )}
    </SettingsItem>
  );
}
