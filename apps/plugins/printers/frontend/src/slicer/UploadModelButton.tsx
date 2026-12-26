// Uploading on the slicer page: a model opens in the editor, an already sliced file is kept for its printers. Used by
// the file list.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { SlicedFileView, SlicerPrinter } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { useIsMounted } from '../shared/useIsMounted';
import { libraryKey } from './projectCache';
import { ModelButton } from './ModelButton';
import { SlicedPrintersDialog } from './SlicedPrintersDialog';
import { createFile, deleteSliced, isModelFile, MODEL_ENDINGS, slicerPath, uploadSliced } from './slicerApi';

export function UploadModelButton({
  label,
  printers,
  printerId,
  from,
}: {
  label: string;
  printers: SlicerPrinter[];
  /** The printer the person came for. */
  printerId: number | null;
  from: number | null;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  /** An uploaded file whose printers are still to be named. */
  const [asked, setAsked] = useState<SlicedFileView | null>(null);
  const isMounted = useIsMounted();
  const extensions = [...new Set(printers.flatMap((printer) => printer.extensions))];
  const slices = printers.some((printer) => printer.slices);

  const reload = () => client.invalidateQueries({ queryKey: libraryKey });

  const keep = async (file: File) => {
    const view = await uploadSliced(file);
    if (view.printerIds.length === 0) setAsked(view);
    await reload();
  };

  const take = async (file: File) => {
    const name = file.name.toLowerCase();
    if (!slices || !isModelFile(name) || name.endsWith('.gcode.3mf')) return keep(file);
    const { id } = await createFile(file, printerId ?? undefined).catch(async (failure: unknown) => {
      // A `.3mf` may hold G-code already, which only the server can tell. That the printer the person came for cannot
      // print it does not matter here: the file is asked about like any other.
      const sliced = ['model_sliced', 'model_sliced_unprintable'];
      if (!(failure instanceof PrintersApiError) || !sliced.includes(failure.code ?? '')) {
        // Without an answer the file may be there all the same.
        void reload();
        throw failure;
      }
      await keep(file);
      return { id: null };
    });
    if (id === null) return;
    void reload();
    if (isMounted()) navigate(slicerPath(id, printerId, from));
  };

  return (
    <>
      <ModelButton
        label={label}
        variant="primary"
        accept={[...(slices ? MODEL_ENDINGS : []), ...extensions]}
        onFile={take}
      />
      {asked && (
        <SlicedPrintersDialog
          file={asked}
          isNew
          onSaved={async () => {
            setAsked(null);
            await reload();
          }}
          onClose={async () => {
            // Without a printer the file could never be started: cancelling takes it away again.
            setAsked(null);
            await deleteSliced(asked.id).catch(() => undefined);
            await reload();
          }}
        />
      )}
    </>
  );
}
