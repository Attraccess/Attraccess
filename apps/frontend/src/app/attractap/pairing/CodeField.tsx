import { Button, Input, Label, TextField, useOverlayState } from '@heroui/react';
import { CameraIcon } from 'lucide-react';
import { QrScannerModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { enrollmentCodeFromScan, formatEnrollmentCode } from './enrollmentCode';
import { PairingFlow } from './usePairingFlow';
import de from './de.json';
import en from './en.json';

export function CodeField({ flow, insecure }: Readonly<{ flow: PairingFlow; insecure: boolean }>) {
  const { t } = useTranslations({ de, en });
  const scanner = useOverlayState();
  const scan = (raw: string) => {
    const scanned = enrollmentCodeFromScan(raw);
    if (scanned) flow.setCodeFromScan(formatEnrollmentCode(scanned));
  };
  return (
    <div className="flex items-end gap-2">
      <TextField className="min-w-0 grow" value={flow.codeInput} onChange={flow.setCodeInput} isDisabled={!flow.idle}>
        <Label>{t(flow.bleBridge ? 'dialog.bridgeCodeLabel' : 'dialog.codeLabel')}</Label>
        <Input
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={16}
          placeholder="K7P-3XQ"
          className="font-mono tracking-widest"
          data-cy="attractap-pairing-code-input"
        />
      </TextField>
      {/* A bridge's code is only on its setup page, never as a QR code. */}
      {!insecure && !flow.bleBridge && (
        <>
          <Button variant="secondary" className="shrink-0" onPress={scanner.open} data-cy="attractap-pairing-scan">
            <CameraIcon className="size-4" />
            {t('dialog.scan')}
          </Button>
          <QrScannerModal
            isOpen={scanner.isOpen}
            onOpenChange={scanner.setOpen}
            title={t('dialog.scanTitle')}
            findProblem={(raw) => (enrollmentCodeFromScan(raw) ? null : t('dialog.scanWrong'))}
            fallbackHint={t('dialog.scanFallback')}
            onScan={scan}
          />
        </>
      )}
    </div>
  );
}
