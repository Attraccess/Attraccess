import { Button } from '@heroui/react';
import { useState } from 'react';
import { useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useFlowContext } from '../../../context/flowContext';
import { useOptionalFlowEditSession } from '../../../editSession/flowEditSessionContext';
import { useNodeRunData } from '../../../editSession/useNodeRunData';
import { isTestActive } from '../../../editSession/testPhase';
import { useNow } from '../../../editSession/useNow';
import { LoadInputProgress } from './LoadInputProgress';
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
  // Pending only for the step whose input is being loaded, not for every step while some test starts.
  const [isRequesting, setIsRequesting] = useState(false);
  const test = session?.test;
  const loadingTest = test?.targetNodeId === nodeId ? test : null;
  const now = useNow(Boolean(loadingTest && !loadingTest.finishedAt));

  if (isTrigger) return <p className="text-sm text-muted">{t('nodeEditorView.input.trigger')}</p>;

  // "Load input data" tests the canvas, which only an edit session of this page can do.
  const canLoad = !readOnly && session !== undefined;
  const isLoadingThis = loadingTest !== null && isTestActive(loadingTest, now);
  const hasPaths = runData?.input !== undefined && !runData.inputTruncated;
  const load = async () => {
    setIsRequesting(true);
    try {
      await loadInputFor(nodeId);
    } finally {
      setIsRequesting(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* The test runs the steps before this one for real, and its card is hidden behind this dialog. */}
      {loadingTest && isLoadingThis && session ? (
        <LoadInputProgress test={loadingTest} now={now} onStop={session.cancelTest} />
      ) : null}
      <RunDataPanel
        value={runData?.input}
        source={runDataSourceLine(runData, 'input', t, language)}
        truncated={runData?.inputTruncated}
        truncatedText={runData?.inputText}
        draggablePaths={!readOnly}
        empty={
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm">{t('nodeEditorView.input.empty')}</p>
            {canLoad ? (
              <Button
                size="sm"
                variant="secondary"
                isPending={isRequesting || isLoadingThis}
                onPress={() => void load()}
                data-cy="node-editor-load-input"
              >
                {t('nodeEditorView.input.load')}
              </Button>
            ) : null}
            {readOnly ? null : (
              <p className="text-xs text-muted">{t('nodeEditorView.input.typeByHand', { example: TYPED_EXAMPLE })}</p>
            )}
          </div>
        }
      />
      {hasPaths && !readOnly ? <p className="text-xs text-muted">{t('nodeEditorView.input.dragHint')}</p> : null}
    </div>
  );
}
