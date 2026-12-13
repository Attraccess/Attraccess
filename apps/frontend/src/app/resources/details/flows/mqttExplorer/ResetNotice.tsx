import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResetSetting } from './topicNodes';
import de from './de.json';
import en from './en.json';

/** Says which settings of the chosen node do not fit the topic, before they are reset. */
export function ResetNotice({ settings }: Readonly<{ settings: readonly ResetSetting[] }>) {
  const { t } = useTranslations({ en, de });
  if (settings.length === 0) return <p className="text-sm text-muted">{t('useTopic.settingsStay')}</p>;
  return (
    <StatusAlert status="warning" title={t('useTopic.reset.title')} data-cy="use-topic-reset">
      <ul className="list-disc pl-4">
        {settings.map((setting) => (
          <li key={setting}>{t(`useTopic.reset.${setting}`)}</li>
        ))}
      </ul>
      {t('useTopic.reset.others')}
    </StatusAlert>
  );
}
