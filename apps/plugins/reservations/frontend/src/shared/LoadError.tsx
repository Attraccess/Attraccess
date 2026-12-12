import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import { describeError } from '../lib/errors';

interface Props {
  title: string;
  error: unknown;
  onRetry?: () => void;
  'data-cy'?: string;
}

/** A failed load with the localised reason and a way to try again. */
export function LoadError({ title, error, onRetry, 'data-cy': dataCy }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  return (
    <div className="rv:flex rv:flex-col rv:items-start rv:gap-3" data-cy={dataCy}>
      <StatusAlert status="danger" title={title}>
        {describeError(error, t)}
      </StatusAlert>
      {onRetry && (
        <Button size="sm" variant="secondary" onPress={onRetry} data-cy={dataCy && `${dataCy}-retry`}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
