// Uploads a sliced file, or a model when slicing is offered: a model opens in the slicer.
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { BoxesIcon, UploadIcon } from 'lucide-react';
import { PrintersApiError, uploadFile, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { createProject, fetchSlicer, isModelFile, MODEL_ENDINGS, slicerPath } from '../slicer/slicerApi';
import { errorText } from './errorText';

/** A `.3mf` may hold G-code already; the server says so by refusing one that does not. */
const NOT_SLICED = ['file_not_sliced', 'file_type'];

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
  const navigate = useNavigate();
  const slicer = useQuery({
    queryKey: ['printers', 'slicer', printerId],
    queryFn: () => fetchSlicer(printerId),
    retry: false,
  });
  const slicing = !!slicer.data;

  const slice = async (file: File) => {
    const project = await createProject(printerId, file);
    navigate(slicerPath(printerId, project.id));
  };

  const take = async (file: File) => {
    const name = file.name.toLowerCase();
    const model = slicing && isModelFile(name) && !name.endsWith('.gcode.3mf');
    if (model && !name.endsWith('.3mf')) return slice(file);
    try {
      await onUploaded(await uploadFile(printerId, file));
    } catch (failure) {
      if (!model || !(failure instanceof PrintersApiError) || !NOT_SLICED.includes(failure.code ?? '')) throw failure;
      // A sliced file of a kind this printer does not take is refused by both: then the first refusal says why.
      await slice(file).catch((refused: unknown) => {
        throw refused instanceof PrintersApiError && refused.code === 'model_sliced' ? failure : refused;
      });
    }
  };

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
      {slicing && (
        <Button variant="secondary" onPress={() => navigate(slicerPath(printerId))} data-cy="printers-slicer-open">
          <BoxesIcon className="pr:size-4" /> {t('slicer.title')}
        </Button>
      )}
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
