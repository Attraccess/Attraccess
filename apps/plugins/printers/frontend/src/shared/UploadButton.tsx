// Uploads a sliced file, or a model when slicing is offered: a model opens in the slicer.
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { UploadIcon } from 'lucide-react';
import { uploadFile, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { libraryKey } from '../slicer/projectCache';
import { canSlice, createFile, fetchSlicer, MODEL_ENDINGS, slicerPath } from '../slicer/slicerApi';
import { errorText } from './errorText';
import { codeOf, sendModel } from './sendModel';
import { useIsMounted } from './useIsMounted';

export function UploadButton({
  printerId,
  accept,
  onUploaded,
  onBusy,
  from,
}: {
  printerId: number;
  /** The resource the person is on, to come back to from the editor. */
  from?: number;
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
  const navigate = useNavigate();
  const client = useQueryClient();
  const isMounted = useIsMounted();
  const slicer = useQuery({
    queryKey: ['printers', 'slicer', printerId],
    queryFn: () => fetchSlicer(printerId),
    retry: false,
  });
  const slicing = canSlice(slicer.data);

  const slice = async (file: File) => {
    const { id } = await createFile(file, printerId);
    void client.invalidateQueries({ queryKey: libraryKey });
    if (isMounted()) navigate(slicerPath(id, printerId, from));
  };

  const keep = async (file: File) => onUploaded(await uploadFile(printerId, file));

  const take = (file: File) =>
    slicing
      ? sendModel(file, { slice, keep, sliced: ['model_sliced'], takes3mf: !!accept?.includes('.3mf') })
      : keep(file);

  const report = (next: boolean) => {
    setBusy(next);
    onBusy?.(next);
  };

  const refusal = (failure: unknown): string => {
    const text = errorText(failure, language);
    const wrongType = codeOf(failure) === 'file_type';
    if (!wrongType || !accept?.length || text.includes(accept[0])) return text;
    return `${text} ${t('files.allowed', { types: accept.join(', ') })}`;
  };

  const upload = async (file: File | undefined) => {
    if (!file || busy) return;
    report(true);
    try {
      await take(file);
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
        accept={accept && [...accept, ...(slicing ? MODEL_ENDINGS : [])].join(',')}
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
