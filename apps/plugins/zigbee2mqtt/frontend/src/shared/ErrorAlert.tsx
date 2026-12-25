import { StatusAlert, useTranslationState } from '@attraccess/plugins-frontend-ui';

/** Why something did not work, as the server said it: in the page's language where it sends both. */
export function ErrorAlert({ error }: { error: (Error & { text?: { en?: string; de?: string } }) | null | undefined }) {
  const language = useTranslationState((state) => state.language);
  if (!error) return null;
  return (
    <StatusAlert status="danger" role="alert">
      {error.text?.[language === 'de' ? 'de' : 'en'] ?? error.message}
    </StatusAlert>
  );
}
