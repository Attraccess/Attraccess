import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { ScadaFeedForm } from './ScadaFeedForm';
import { ScadaFeedStatusPanel } from './ScadaFeedStatusPanel';
import en from './en.json';
import de from './de.json';

interface ScadaFeedSectionProps {
  mqttServerId: number;
  /** Inside a collapsible section that already names it: no heading and no top border of its own. */
  embedded?: boolean;
}

/**
 * The Sparkplug B feed on the MQTT server edit page. It saves on its own, apart from the server form, and says so.
 * Not a Card: form fields never sit on a Card surface (ATT-294).
 */
export function ScadaFeedSection({ mqttServerId, embedded = false }: Readonly<ScadaFeedSectionProps>) {
  const { t } = useTranslations({ en, de });
  const { status } = useModuleLicense('scada');

  // Nothing while the license loads: the settings requests of an unlicensed instance are refused. A license that
  // failed to load counts as not licensed.
  if (status === 'loading') return null;
  const licensed = status === 'licensed';

  return (
    <section
      className={
        embedded ? 'w-full flex flex-col gap-4' : 'w-full flex flex-col gap-4 pt-6 border-t border-default-200'
      }
      data-cy="scada-feed-section"
    >
      {!embedded && <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">{t('title')}</h3>}
      <p className="text-sm text-muted">{t('description')}</p>
      {licensed && (
        <p className="text-sm text-muted" data-cy="scada-feed-saved-separately">
          {t('savedSeparately')}
        </p>
      )}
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
    </section>
  );
}
