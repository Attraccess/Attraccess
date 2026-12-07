import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { PROFILE_LABELS } from '../../shared/profiles/labels';
import de from './de.json';
import en from './en.json';

/** The page's copy with the profile catalogue's texts (`profiles.*`), which the backend flow node shares. */
export const MATTER_COPY = {
  en: { ...en, profiles: PROFILE_LABELS.en },
  de: { ...de, profiles: PROFILE_LABELS.de },
};

export const useMatterTranslations = () => useTranslations(MATTER_COPY);
