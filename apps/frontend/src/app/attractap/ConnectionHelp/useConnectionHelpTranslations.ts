import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';

/** The texts of the connection help, shared by its components. */
export function useConnectionHelpTranslations() {
  return useTranslations({ de, en });
}
