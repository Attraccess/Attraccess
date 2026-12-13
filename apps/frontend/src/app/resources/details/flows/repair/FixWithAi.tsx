import { Description, Label, TextArea, TextField } from '@heroui/react';
import { CopyIcon, SparklesIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { ApiError, FlowRepairProblemDto, FlowRepairPromptRequestDto } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useCopyToClipboard } from '../../../../../hooks/useCopyToClipboard';
import type { FlowOwner } from '../flowOwner';
import { useCreateFlowRepairPrompt } from './flowRepairApi';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  owner: FlowOwner;
  document: string;
  problems: FlowRepairProblemDto[];
}

const isSameRequest = (a: FlowRepairPromptRequestDto, b: FlowRepairPromptRequestDto) =>
  a.document === b.document && a.problems === b.problems && a.description === b.description;

/** Writes the request with which any AI chat can repair the flow. The user copies it; nothing is sent. */
export function FixWithAi({ owner, document, problems }: Readonly<Props>) {
  const { t, tExists } = useFlowRepairTranslations();
  const toast = useToastMessage();
  const copy = useCopyToClipboard({ title: t('copyFailed.title'), description: t('copyFailed.description') });
  const createPrompt = useCreateFlowRepairPrompt(owner);
  const [description, setDescription] = useState('');
  const [written, setWritten] = useState<{ prompt: string; request: FlowRepairPromptRequestDto } | null>(null);
  const [isPending, setIsPending] = useState(false);

  const request = { document, problems, description: description.trim() || undefined };
  // A request for another document, other problems or another description must not be copied any more.
  const prompt = written && isSameRequest(written.request, request) ? written.prompt : '';

  const create = async () => {
    setIsPending(true);
    try {
      setWritten({ prompt: await createPrompt(request), request });
    } catch (error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    } finally {
      setIsPending(false);
    }
  };

  return (
    <section className="flex flex-col items-start gap-3" aria-label={t('ai.title')} data-cy="flow-repair-ai">
      <h2 className="text-lg font-semibold">{t('ai.title')}</h2>
      <p className="text-sm">{t('ai.steps')}</p>
      <p className="text-sm text-muted">{t('ai.privacy')}</p>
      <TextField value={description} onChange={setDescription} fullWidth maxLength={2000}>
        <Label>{t('ai.description')}</Label>
        <TextArea rows={2} placeholder={t('ai.descriptionPlaceholder')} />
      </TextField>
      <Button
        variant={prompt ? 'secondary' : 'primary'}
        onPress={create}
        isPending={isPending}
        data-cy="flow-repair-create-prompt"
      >
        <SparklesIcon size={16} />
        {t(prompt ? 'ai.createAgain' : 'ai.create')}
      </Button>
      {prompt && (
        <>
          <TextField value={prompt} isReadOnly fullWidth>
            <Label>{t('ai.prompt')}</Label>
            <TextArea rows={8} className="font-mono text-xs" data-cy="flow-repair-prompt" />
            <Description>{t('ai.copiedDescription')}</Description>
          </TextField>
          <Button
            variant="primary"
            onPress={() => copy(prompt, { title: t('ai.copied'), description: t('ai.copiedDescription') })}
            data-cy="flow-repair-copy-prompt"
          >
            <CopyIcon size={16} />
            {t('ai.copy')}
          </Button>
        </>
      )}
    </section>
  );
}
