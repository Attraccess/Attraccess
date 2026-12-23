import { useId } from 'react';
import { Link } from '@heroui/react';
import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { UpdateServerSettingsDto } from '@attraccess/react-query-client';
import { SettingsRow } from '../SettingsRow';
import en from './en.json';
import de from './de.json';

interface LicenseServerSwitchesProps {
  licenseServerEnabled: boolean;
  telemetryEnabled: boolean;
  isDisabled?: boolean;
  onChange: (change: Pick<UpdateServerSettingsDto, 'licenseServerEnabled' | 'telemetryEnabled'>) => void;
}

/**
 * Whether this instance contacts the license server and sends telemetry, with what is sent. Used in Settings → General
 * and in the first-time setup. Telemetry needs the connection, so it reads as off without it.
 */
export function LicenseServerSwitches({
  licenseServerEnabled,
  telemetryEnabled,
  isDisabled,
  onChange,
}: Readonly<LicenseServerSwitchesProps>) {
  const { t } = useTranslations({ en, de });
  const hintId = useId();
  return (
    <>
      <SettingsRow label={t('licenseServer.label')} hint={t('licenseServer.hint')} hintId={`${hintId}-connect`}>
        <LabeledSwitch
          aria-label={t('licenseServer.label')}
          aria-describedby={`${hintId}-connect`}
          isSelected={licenseServerEnabled}
          isDisabled={isDisabled}
          onChange={(next) => onChange({ licenseServerEnabled: next })}
        />
      </SettingsRow>
      <SettingsRow
        label={t('telemetry.label')}
        hintId={`${hintId}-telemetry`}
        hint={
          <>
            {t('telemetry.hint')}{' '}
            <Link href={t('docsUrl')} target="_blank" rel="noreferrer" className="text-xs">
              {t('docs')}
              <Link.Icon />
            </Link>
          </>
        }
      >
        <LabeledSwitch
          aria-label={t('telemetry.label')}
          aria-describedby={`${hintId}-telemetry`}
          isSelected={licenseServerEnabled && telemetryEnabled}
          isDisabled={isDisabled || !licenseServerEnabled}
          onChange={(next) => onChange({ telemetryEnabled: next })}
        />
      </SettingsRow>
    </>
  );
}
