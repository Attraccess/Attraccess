import { Description, Label, TextArea, TextField } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import type { FlowOwner } from '../flowOwner';
import { canOpenOnCanvas, type CheckedDocument } from './flowDocument';
import { useCheckFlowDocument } from './flowRepairApi';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  owner: FlowOwner;
  /** The last pasted text that was checked and still has problems. */
  checked: CheckedDocument | null;
  onChecked: (checked: CheckedDocument | null) => void;
  onShowOnCanvas: (checked: CheckedDocument) => void;
  /** Whether there is pasted text that leaving the page would lose. */
  onHasText: (hasText: boolean) => void;
}

/** Takes the repaired text. A flow without problems goes to the canvas, any other shows what is still wrong. */
export function PasteRepairedFlow({ owner, checked, onChecked, onShowOnCanvas, onHasText }: Readonly<Props>) {
  const { t, tExists } = useFlowRepairTranslations();
  const toast = useToastMessage();
  const checkDocument = useCheckFlowDocument(owner);
  const [text, setText] = useState('');
  const [isPending, setIsPending] = useState(false);

  const hasText = text.trim() !== '';
  useEffect(() => {
    onHasText(hasText);
    return () => onHasText(false);
  }, [hasText, onHasText]);

  const check = async () => {
    setIsPending(true);
    try {
      const result = await checkDocument(text);
      if (result.canvas && result.problems.length === 0) onShowOnCanvas(result);
      else onChecked(result);
    } catch (error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    } finally {
      setIsPending(false);
    }
  };

  return (
    <section className="flex flex-col items-start gap-3" aria-label={t('paste.title')} data-cy="flow-repair-paste">
      <h2 className="text-lg font-semibold">{t('paste.title')}</h2>
      <TextField value={text} onChange={setText} fullWidth>
        <Label>{t('paste.label')}</Label>
        <TextArea rows={8} spellCheck={false} className="font-mono text-xs" data-cy="flow-repair-paste-text" />
        <Description>{t('paste.hint')}</Description>
      </TextField>
      {checked && (
        <StatusAlert status="warning">
          {t('paste.stillProblems', { count: checked.problems.length })}
          {canOpenOnCanvas(checked) ? ` ${t('paste.canShow')}` : null}
        </StatusAlert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onPress={check}
          isPending={isPending}
          isDisabled={!hasText}
          data-cy="flow-repair-check"
        >
          {t('paste.check')}
        </Button>
        {checked && canOpenOnCanvas(checked) && (
          <Button variant="secondary" onPress={() => onShowOnCanvas(checked)} data-cy="flow-repair-show">
            {t('paste.show')}
          </Button>
        )}
        {checked && (
          <Button variant="ghost" onPress={() => onChecked(null)}>
            {t('paste.original')}
          </Button>
        )}
      </div>
    </section>
  );
}
