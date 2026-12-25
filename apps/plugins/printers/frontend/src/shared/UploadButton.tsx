import { useRef, useState } from 'react';
import { Button, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { UploadIcon } from 'lucide-react';
import { PrintersApiError, uploadFile, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from './errorText';

export function UploadButton({
  printerId,
  accept,
  onUploaded,
  onBusy,
}: {
  printerId: number;
  /** File name endings the printer takes. */
  accept?: string[];
  onUploaded: (file: PrinterFile) => unknown;
  /** Told when an upload begins and ends. */
  onBusy?: (busy: boolean) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const report = (next: boolean) => {
    setBusy(next);
    onBusy?.(next);
  };

  const refusal = (failure: unknown): string => {
    const text = errorText(failure, language);
    const wrongType = failure instanceof PrintersApiError && failure.code === 'file_type';
    if (!wrongType || !accept?.length || text.includes(accept[0])) return text;
    return `${text} ${t('files.allowed', { types: accept.join(', ') })}`;
  };

  const upload = async (file: File | undefined) => {
    if (!file || busy) return;
    report(true);
    try {
      await onUploaded(await uploadFile(printerId, file));
    } catch (failure) {
      setError(refusal(failure));
    } finally {
      report(false);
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
        <UploadIcon className="pr:size-4" /> {t(busy ? 'files.uploading' : 'files.upload')}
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
