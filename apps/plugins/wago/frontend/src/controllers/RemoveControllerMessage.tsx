import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { type Ref, useImperativeHandle, useState } from 'react';
import { useWagoTranslations } from '../i18n';

export interface RemoveControllerMessageHandle {
  showError: (error: string | null) => void;
}

// Body of the remove confirmation; it shows a failed attempt's error while the dialog stays open.
export function RemoveControllerMessage({
  name,
  claimed,
  ref,
}: {
  name: string;
  claimed: boolean;
  ref: Ref<RemoveControllerMessageHandle>;
}) {
  const { t, tBackendMessage } = useWagoTranslations();
  const [error, setError] = useState<string | null>(null);
  useImperativeHandle(ref, () => ({ showError: setError }), []);

  return (
    <div className="wg:space-y-4">
      <p>{t('remove.question', { name })}</p>
      <StatusAlert status="warning">{t(claimed ? 'remove.description' : 'remove.unclaimedDescription')}</StatusAlert>
      {error && <StatusAlert status="danger">{tBackendMessage(error)}</StatusAlert>}
    </div>
  );
}
