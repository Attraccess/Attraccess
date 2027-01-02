import { Button } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useSetupsQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/** Running and failed setups, each with the way back to it. */
export function UnfinishedSetups({ onOpen }: { onOpen: (setupId: number) => void }) {
  const { t } = useWagoTranslations();
  const setups = useSetupsQuery().data ?? [];
  if (!setups.length) return null;
  return (
    <section>
      <h2 className="wg:font-semibold">{t('setup.list.title')}</h2>
      <ul className="wg:divide-y wg:divide-separator">
        {setups.map((setup) => (
          <li key={setup.id} className="wg:flex wg:items-center wg:gap-3 wg:py-2">
            <span className="wg:min-w-0 wg:flex-1 wg:break-words">{setup.name}</span>
            <Chip size="sm" variant="soft" color={setup.state === 'failed' ? 'warning' : 'default'}>
              {t(`setup.list.${setup.state}`)}
            </Chip>
            <Button
              size="sm"
              variant="secondary"
              aria-label={t('setup.list.openFor', { name: setup.name })}
              onPress={() => onOpen(setup.id)}
            >
              {t('setup.list.open')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
