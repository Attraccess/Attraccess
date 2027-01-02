// Choosing a model file and doing something with it.
import { useRef, useState } from 'react';
import { Button, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { PlusIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { MODEL_ENDINGS } from './slicerApi';
import { ToolButton } from './ToolButton';

export function ModelButton({
  label,
  variant = 'secondary',
  accept = MODEL_ENDINGS,
  isTool = false,
  onFile,
}: {
  label: string;
  variant?: 'primary' | 'secondary';
  /** File name endings offered. */
  accept?: string[];
  /** One of the tools over the plate: only its picture shows. */
  isTool?: boolean;
  onFile: (file: File) => Promise<unknown>;
}) {
  const { t, language } = usePrinterTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onFile(file);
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
        accept={accept.join(',')}
        data-cy="printers-model-input"
        onChange={(event) => {
          void take(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {isTool ? (
        <ToolButton
          label={label}
          icon={<PlusIcon className="pr:size-4.5" />}
          onPress={() => input.current?.click()}
          isPending={busy}
        />
      ) : (
        <Button variant={variant} onPress={() => input.current?.click()} isPending={busy}>
          <PlusIcon className="pr:size-4" /> {label}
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
