import { Button, Heading, Spinner } from '@heroui/react';
import { t } from '../translate';

interface Props {
  count: number;
  disconnecting: boolean;
  onConfirm: () => void;
  onBack: () => void;
}

/** Before a PC forgets its registration while entries for the audit log could not be sent. */
export function UnsentStep({ count, disconnecting, onConfirm, onBack }: Props) {
  return (
    <>
      <div>
        <Heading>{t('unsent.title')}</Heading>
        <p className="text-sm leading-5 text-muted">{t('unsent.description', { count })}</p>
      </div>
      <Button variant="danger" fullWidth isDisabled={disconnecting} onPress={onConfirm}>
        {disconnecting ? <Spinner /> : t('unsent.confirm')}
      </Button>
      <Button variant="secondary" fullWidth isDisabled={disconnecting} onPress={onBack}>
        {t('settings.back')}
      </Button>
    </>
  );
}
