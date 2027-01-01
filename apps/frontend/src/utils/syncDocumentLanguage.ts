import { useTranslationState } from '@attraccess/plugins-frontend-ui';

/** Keeps `<html lang>` on the language in use, so screen readers pronounce the page's texts correctly. */
export function syncDocumentLanguage(): () => void {
  const apply = () => {
    document.documentElement.lang = useTranslationState.getState().language;
  };
  apply();
  return useTranslationState.subscribe(apply);
}
