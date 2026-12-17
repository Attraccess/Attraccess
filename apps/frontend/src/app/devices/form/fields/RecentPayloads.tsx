// The shared Button wraps its content in a span that does not shrink, so a long message could not be cut.
import { Button } from '@heroui/react';
import { shortened } from '../samples/suggestions';
import { useFormTranslations } from '../useFormTranslations';

interface RecentPayloadsProps {
  payloads: readonly string[];
  onPick: (payload: string) => void;
}

/** The last messages seen on a topic, each one press away from filling in a message to send. */
export function RecentPayloads({ payloads, onPick }: Readonly<RecentPayloadsProps>) {
  const { t } = useFormTranslations();
  if (payloads.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted">{t('samples.recentPayloads')}</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('samples.recentPayloads')}>
        {payloads.map((payload) => (
          <Button
            key={payload}
            size="sm"
            variant="secondary"
            className="max-w-full"
            aria-label={t('samples.usePayload', { payload: shortened(payload, 48) })}
            onPress={() => onPick(payload)}
          >
            <span className="min-w-0 truncate font-mono">{shortened(payload, 48)}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}
