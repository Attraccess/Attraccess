import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { getRootPassword } from '../api/client';
import { useWagoTranslations } from '../i18n';

/** Shows the root password after asking; the server records each look in the audit log. */
export function RootPasswordButton({ controllerId }: { controllerId: number }) {
  const { t } = useWagoTranslations();
  // Kept here only: the password never enters the query cache.
  const [password, setPassword] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function show() {
    setFailed(false);
    try {
      setPassword((await getRootPassword(controllerId)).password);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      {password === null ? (
        <ConfirmableButton
          status="warning"
          label={t('management.password.show')}
          onConfirm={show}
          confirm={{
            title: t('management.password.title'),
            message: t('management.password.message'),
            confirmLabel: t('management.password.show'),
            cancelLabel: t('common.cancel'),
          }}
        />
      ) : (
        <>
          <Button variant="secondary" onPress={() => setPassword(null)}>
            {t('management.password.hide')}
          </Button>
          <code className="wg:basis-full wg:break-all wg:order-last" aria-label={t('management.password.label')}>
            {password}
          </code>
        </>
      )}
      {failed && (
        // Below the button row, which it would otherwise split.
        <div className="wg:basis-full wg:order-last">
          <StatusAlert status="danger" role="alert">
            {t('management.password.failed')}
          </StatusAlert>
        </div>
      )}
    </>
  );
}
