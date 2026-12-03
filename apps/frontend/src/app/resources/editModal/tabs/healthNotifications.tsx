import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Description, Input, Label, TextField } from '@heroui/react';
import { EditorTabProps } from './props';
import en from '../resourceEditModal.en.json';
import de from '../resourceEditModal.de.json';

/** How long a health problem must last before maintainers are notified. An emptied field is NaN until filled. */
export function HealthNotificationsTab({ formData, setField }: EditorTabProps) {
  const { t } = useTranslations({ en, de });
  const seconds = formData.healthNotificationGracePeriodSeconds ?? 60;

  return (
    // A text field commits while typing; HeroUI's NumberField commits on blur, which swallows the first press on Save.
    <TextField
      value={Number.isNaN(seconds) ? '' : String(seconds)}
      onChange={(value) =>
        setField('healthNotificationGracePeriodSeconds', value.trim() === '' ? Number.NaN : Number(value))
      }
      data-cy="resource-edit-modal-health-notification-grace-input"
      className="w-full"
    >
      <Label>{t('inputs.healthNotifications.gracePeriod.label')}</Label>
      <Input type="number" min={0} max={86400} step={1} className="w-full" />
      <Description>{t('inputs.healthNotifications.gracePeriod.description')}</Description>
    </TextField>
  );
}
