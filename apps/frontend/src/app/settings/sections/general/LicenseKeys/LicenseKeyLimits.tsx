import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { limitValue } from './licenseKeyText';
import en from './en.json';
import de from './de.json';

const KNOWN_LIMITS = ['users', 'resources'];

/** One line per usage limit of a key. */
export function LicenseKeyLimits({ usageLimits }: Readonly<{ usageLimits: Record<string, unknown> }>) {
  const { t, tExists } = useTranslations({ en, de });

  return [...new Set([...KNOWN_LIMITS, ...Object.keys(usageLimits)])].map((name) => (
    <div key={name} className="lg:whitespace-nowrap">
      {tExists(`limits.${name}`) ? t(`limits.${name}`) : name}: {limitValue(usageLimits[name]) ?? t('limits.unlimited')}
    </div>
  ));
}
