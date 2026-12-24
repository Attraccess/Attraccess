import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { CopyIcon } from 'lucide-react';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard';
import { copyText } from './copyText';
import en from './en.json';
import de from './de.json';

interface CopyInstanceIdButtonProps {
  instanceId: string;
  /** Where the Instance ID does not stand right next to the button. */
  showFullLabel?: boolean;
}

export function CopyInstanceIdButton({ instanceId, showFullLabel = false }: Readonly<CopyInstanceIdButtonProps>) {
  const { t } = useTranslations({ en, de });
  const copy = useCopyToClipboard(
    { title: t('copyFailed.title'), description: t('copyFailed.description', { instanceId }) },
    copyText,
  );

  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={t('copyInstanceId')}
      onPress={() => void copy(instanceId, { title: t('copied') })}
      data-cy="copy-instance-id"
    >
      <CopyIcon size={16} className={showFullLabel ? 'max-sm:hidden' : undefined} aria-hidden />
      {showFullLabel ? t('copyInstanceId') : t('copy')}
    </Button>
  );
}
