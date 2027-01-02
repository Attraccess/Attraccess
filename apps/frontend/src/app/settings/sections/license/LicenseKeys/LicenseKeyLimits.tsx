import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { limitValue } from './licenseKeyText';
import en from './en.json';
import de from './de.json';

/**
 * One line per usage limit the key sets; nothing for a key that sets none. A limit the key leaves out is not shown: the
 * key says nothing about it, so the other keys of the instance decide it.
 */
export function LicenseKeyLimits({ usageLimits }: Readonly<{ usageLimits: Record<string, unknown> }>) {
  const { t, tExists } = useTranslations({ en, de });
  return Object.keys(usageLimits).map((name) => (
    <div key={name} className="lg:whitespace-nowrap">
      {tExists(`limits.${name}`) ? t(`limits.${name}`) : name}: {limitValue(usageLimits[name]) ?? t('limits.unlimited')}
    </div>
  ));
}
