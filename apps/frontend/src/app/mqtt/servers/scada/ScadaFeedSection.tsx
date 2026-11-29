import { Card } from '@heroui/react';
import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { ScadaFeedForm } from './ScadaFeedForm';
import { ScadaFeedStatusPanel } from './ScadaFeedStatusPanel';
import en from './en.json';
import de from './de.json';

/** The Sparkplug B feed on the MQTT server edit page. A card of its own: it saves apart from the server form. */
export function ScadaFeedSection({ mqttServerId }: Readonly<{ mqttServerId: number }>) {
  const { t } = useTranslations({ en, de });
  const { data: license } = useGetLicenseInformation();

  // Nothing until the license is known: the settings requests of an unlicensed instance are refused.
  if (!license) return null;
  const licensed = license.modules.includes('scada');

  return (
    <Card className="w-full" data-cy="scada-feed-section">
      <Card.Header>
        <Card.Title>{t('title')}</Card.Title>
        <Card.Description>{t('description')}</Card.Description>
        {licensed && <Card.Description data-cy="scada-feed-saved-separately">{t('savedSeparately')}</Card.Description>}
      </Card.Header>
      <Card.Content className="flex flex-col gap-4">
        {licensed ? (
          <>
            {/* The form loads once: another server needs a form of its own. */}
            <ScadaFeedForm key={mqttServerId} mqttServerId={mqttServerId} />
            <ScadaFeedStatusPanel mqttServerId={mqttServerId} />
          </>
        ) : (
          <>
            <p className="text-sm text-muted" data-cy="scada-feed-not-licensed">
              {t('notLicensed')}
            </p>
            <LabeledSwitch isSelected={false} isDisabled data-cy="scada-feed-enabled">
              {t('enabled')}
            </LabeledSwitch>
          </>
        )}
      </Card.Content>
    </Card>
  );
}
