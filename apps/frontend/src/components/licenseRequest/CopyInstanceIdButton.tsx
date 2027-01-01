import { useState } from 'react';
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
  /** Says the outcome beside the button, where a toast would cover other controls. */
  showsResultInline?: boolean;
}

export function CopyInstanceIdButton({
  instanceId,
  showFullLabel = false,
  showsResultInline = false,
}: Readonly<CopyInstanceIdButtonProps>) {
  const { t } = useTranslations({ en, de });
  const copy = useCopyToClipboard(
    { title: t('copyFailed.title'), description: t('copyFailed.description', { instanceId }) },
    copyText,
  );
  const [result, setResult] = useState('');
  const copyInline = async () => {
    setResult('');
    try {
      await copyText(instanceId);
      setResult(t('copied'));
    } catch {
      setResult(t('copyFailed.title'));
    }
  };

  const button = (
    <Button
      size="sm"
      variant="secondary"
      aria-label={t('copyInstanceId')}
      onPress={() => void (showsResultInline ? copyInline() : copy(instanceId, { title: t('copied') }))}
      data-cy="copy-instance-id"
    >
      <CopyIcon size={16} className={showFullLabel ? 'max-sm:hidden' : undefined} aria-hidden />
      {showFullLabel ? t('copyInstanceId') : t('copy')}
    </Button>
  );
  if (!showsResultInline) return button;
  return (
    <>
      {button}
      <span role="status" className="text-sm text-muted">
        {result}
      </span>
    </>
  );
}
