import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { deviceErrorText } from '../shared/deviceErrorText';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplaceFailureProps {
  error: unknown;
  /** The change itself failed: the Change button repeats it, so there is no retry here. */
  isFromChange: boolean;
  onRetry: () => void;
}

/** Says why the replacement could not be looked at or made. */
export function ReplaceFailure({ error, isFromChange, onRetry }: ReplaceFailureProps) {
  const { t, language } = useReplaceTranslations();
  return (
    <StatusAlert status="danger" role="alert">
      <div className="flex flex-col items-start gap-2">
        {deviceErrorText(error, t(isFromChange ? 'result.applyError' : 'preview.error'), language)}
        {!isFromChange && (
          <Button size="sm" variant="secondary" onPress={onRetry}>
            {t('page.retry')}
          </Button>
        )}
      </div>
    </StatusAlert>
  );
}
