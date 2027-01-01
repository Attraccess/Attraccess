import { useCallback } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './translations/en.json';
import de from './translations/de.json';

/** The display name of a license module; an unknown module keeps its key. */
export function useModuleName(): (module: string) => string {
  const { t, tExists } = useTranslations({ en, de });
  return useCallback(
    (module: string) => (tExists(`moduleNames.${module}`) ? t(`moduleNames.${module}`) : module),
    [t, tExists],
  );
}
