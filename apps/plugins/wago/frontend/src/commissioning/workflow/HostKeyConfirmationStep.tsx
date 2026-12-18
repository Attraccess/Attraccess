import { Button } from '@attraccess/plugins-frontend-ui';
import { Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useWagoTranslations } from '../../i18n';
import { reviewedFingerprint } from './reviewedFingerprint';

/** Key the step by session so a different session starts with an empty fingerprint. */
export function HostKeyConfirmationStep({
  expectedFingerprint,
  keyType,
  onConfirm,
}: {
  expectedFingerprint: string;
  /** Ed25519, ECDSA or RSA; sessions scanned before key types were recorded have none. */
  keyType?: string | null;
  onConfirm: (fingerprint: string) => void;
}) {
  const { t } = useWagoTranslations();
  const [fingerprint, setFingerprint] = useState('');
  const reviewed = reviewedFingerprint(fingerprint);
  return (
    <details>
      <summary>{t('commissioningUI.trustedFingerprint')}</summary>
      <p className="wg:break-all wg:text-sm">
        {t('commissioningUI.scannedKey', {
          fingerprint: keyType ? `${keyType} ${expectedFingerprint}` : expectedFingerprint,
        })}
      </p>
      <TextField isRequired name="host-key-fingerprint">
        <Label>{t('commissioningUI.reviewedKey')}</Label>
        <Input value={fingerprint} onChange={(event) => setFingerprint(event.target.value)} />
      </TextField>
      <Button
        variant="secondary"
        isDisabled={!reviewed || reviewed !== expectedFingerprint}
        onPress={() => onConfirm(reviewed)}
      >
        {t('commissioningUI.confirmKey')}
      </Button>
    </details>
  );
}
