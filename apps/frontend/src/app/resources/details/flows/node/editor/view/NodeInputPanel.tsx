import { Button } from '@heroui/react';
import { useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useFlowContext } from '../../../context/flowContext';
import { useOptionalFlowEditSession } from '../../../editSession/flowEditSessionContext';
import { useNodeRunData } from '../../../editSession/useNodeRunData';
import { RunDataPanel } from './RunDataPanel';
import { runDataSourceLine } from './runDataSourceLine';
import de from './de.json';
import en from './en.json';

interface Props {
  nodeId: string;
  /** A trigger starts the flow and receives nothing. */
  isTrigger: boolean;
}

const TYPED_EXAMPLE = '{{resource.name}}';

/** The Input column of the node dialog: what the step received in the newest test or run, or how to get it. */
export function NodeInputPanel({ nodeId, isTrigger }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const language = useTranslationState((state) => state.language);
  const { readOnly, loadInputFor } = useFlowContext();
  const session = useOptionalFlowEditSession();
  const runData = useNodeRunData(nodeId);

  if (isTrigger) return <p className="text-sm text-muted">{t('nodeEditorView.input.trigger')}</p>;

  const test = session?.test;
  const isLoading = Boolean(session?.isStartingTest || (test && test.targetNodeId === nodeId && !test.finishedAt));
  // "Load input data" tests the canvas, which only an edit session of this page can do.
  const canLoad = !readOnly && session !== undefined;
  const hasPaths = runData?.input !== undefined && !runData.truncated;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <RunDataPanel
        value={runData?.input}
        source={runDataSourceLine(runData, 'input', t, language)}
        truncated={runData?.truncated}
        truncatedText={runData?.inputText}
        draggablePaths={!readOnly}
        empty={
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm">{t('nodeEditorView.input.empty')}</p>
            {canLoad ? (
              <Button
                size="sm"
                variant="secondary"
                isPending={isLoading}
                onPress={() => void loadInputFor(nodeId)}
                data-cy="node-editor-load-input"
              >
                {t('nodeEditorView.input.load')}
              </Button>
            ) : null}
            <p className="text-xs text-muted">{t('nodeEditorView.input.typeByHand', { example: TYPED_EXAMPLE })}</p>
          </div>
        }
      />
      {hasPaths && !readOnly ? <p className="text-xs text-muted">{t('nodeEditorView.input.dragHint')}</p> : null}
    </div>
  );
}
