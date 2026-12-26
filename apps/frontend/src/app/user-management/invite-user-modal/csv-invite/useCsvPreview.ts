import { useEffect, useState } from 'react';
import { readPreviewFromFile } from './csv-preview';

export const PREVIEW_ROW_COUNT = 5;

/**
 * Header and first data rows of the selected CSV file; empty while no file is selected or it cannot be parsed.
 * `onHeadersRead` gets each new file's headers once, and is not called for a file without any.
 */
export function useCsvPreview(selectedFile: File | null, onHeadersRead: (headers: string[]) => void) {
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);

  useEffect(() => {
    if (!selectedFile) {
      setCsvHeaders([]);
      setPreviewRows([]);
      return;
    }

    let cancelled = false;

    const loadPreview = async () => {
      try {
        const rows = await readPreviewFromFile(selectedFile, PREVIEW_ROW_COUNT);
        if (cancelled) return;

        const [headerRow = [], ...dataRows] = rows;
        setCsvHeaders(headerRow);
        setPreviewRows(dataRows);
        if (headerRow.some(Boolean)) onHeadersRead(headerRow);
      } catch {
        if (cancelled) return;
        setCsvHeaders([]);
        setPreviewRows([]);
      }
    };

    loadPreview();

    return () => {
      cancelled = true;
    };
  }, [selectedFile, onHeadersRead]);

  return { csvHeaders, previewRows };
}
