import { useTranslationState } from '../i18n';
import { StatusAlert } from './StatusAlert';

interface ErrorAlertProps {
  /** A `PluginApiError` brings `text`, the message in both languages, when the server sent it. */
  error: (Error & { text?: { en?: string; de?: string } }) | null | undefined;
}

/** Why a request failed, as the server said it: in the page's language where it sends both. Nothing without an error. */
export function ErrorAlert({ error }: Readonly<ErrorAlertProps>) {
  const language = useTranslationState((state) => state.language);
  if (!error) return null;
  return (
    <StatusAlert status="danger" role="alert">
      {error.text?.[language === 'de' ? 'de' : 'en'] ?? error.message}
    </StatusAlert>
  );
}
