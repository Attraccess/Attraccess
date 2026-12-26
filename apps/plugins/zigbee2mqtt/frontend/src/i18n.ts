import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';

export const useZigbeeTranslations = () => useTranslations({ en, de });
