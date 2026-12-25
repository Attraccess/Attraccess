import { useRef, useState } from 'react';
import { Button, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { UploadIcon } from 'lucide-react';
import { uploadFile, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from './errorText';

export function UploadButton({
  printerId,
  accept,
  onUploaded,
}: {
  printerId: number;
  /** File name endings the printer takes. */
  accept?: string[];
  onUploaded: (file: PrinterFile) => unknown;
}) {
  const { t, language } = usePrinterTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onUploaded(await uploadFile(printerId, file));
    } catch (failure) {
      setError(errorText(failure, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept?.join(',')}
        data-cy="printers-upload-input"
        onChange={(event) => {
          void upload(event.target.files?.[0]);
          // The same file can be chosen again after a fault.
          event.target.value = '';
        }}
      />
      <Button variant="secondary" onPress={() => input.current?.click()} isPending={busy} data-cy="printers-upload">
        <UploadIcon className="pr:size-4" /> {t('files.upload')}
      </Button>
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('files.uploadFailed')}
      >
        {error}
      </StatusDialog>
    </>
  );
}
