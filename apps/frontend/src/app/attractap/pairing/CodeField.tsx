import { Button, useOverlayState } from '@heroui/react';
import { CameraIcon } from 'lucide-react';
import { ENROLLMENT_CODE_ALPHABET, ENROLLMENT_CODE_LENGTH } from '@attraccess/shared';
import { QrScannerModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { OneTimeCodeInput } from '../../../components/OneTimeCodeInput';
import { cleanCodeInput, enrollmentCodeFromScan } from './enrollmentCode';
import { PairingFlow } from './usePairingFlow';
import de from './de.json';
import en from './en.json';

// The slots take the code's alphabet in either case; typed letters are turned to upper case.
const CODE_PATTERN = `^[${ENROLLMENT_CODE_ALPHABET}${ENROLLMENT_CODE_ALPHABET.toLowerCase()}]*$`;
// The code is shown as XXX-XXX, so the slots are split in two halves.
const GROUP_SIZE = ENROLLMENT_CODE_LENGTH / 2;

export function CodeField({ flow, insecure }: Readonly<{ flow: PairingFlow; insecure: boolean }>) {
  const { t } = useTranslations({ de, en });
  const scanner = useOverlayState();
  const scan = (raw: string) => {
    const scanned = enrollmentCodeFromScan(raw);
    if (scanned) flow.setCodeFromScan(scanned);
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <OneTimeCodeInput
        label={t(flow.bleBridge ? 'dialog.bridgeCodeLabel' : 'dialog.codeLabel')}
        value={flow.codeInput}
        onChange={flow.setCodeInput}
        length={ENROLLMENT_CODE_LENGTH}
        groupSize={GROUP_SIZE}
        pattern={CODE_PATTERN}
        inputMode="text"
        normalize={cleanCodeInput}
        pasteTransformer={cleanCodeInput}
        isDisabled={!flow.idle}
        isPlainCode
        data-cy="attractap-pairing-code-input"
      />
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
