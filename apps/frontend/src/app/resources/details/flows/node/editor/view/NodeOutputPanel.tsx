import { useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useNodeRunData } from '../../../editSession/useNodeRunData';
import { RunDataPanel } from './RunDataPanel';
import { runDataSourceLine } from './runDataSourceLine';
import de from './de.json';
import en from './en.json';

interface Props {
  nodeId: string;
}

/** The message of a failed step's error payload (`{ error, failureKind, ... }`), else the payload as JSON. The API's
 * `FLOW_EXECUTION_ERROR: ` code prefix is for clients, not people, so it is left out. */
function errorText(output: unknown): string {
  const error = typeof output === 'object' && output !== null ? (output as { error?: unknown }).error : output;
  return typeof error === 'string' ? error.replace(/^FLOW_EXECUTION_ERROR:\s*/, '') : JSON.stringify(error ?? output);
}

/** The Output zone of the node dialog: what the step gave in the newest test or run, or why it failed. */
export function NodeOutputPanel({ nodeId }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const language = useTranslationState((state) => state.language);
  const runData = useNodeRunData(nodeId);
  const failed = runData?.status === 'failed';

  return (
    <RunDataPanel
      kind="output"
      value={runData?.output}
      source={runDataSourceLine(runData?.output !== undefined || failed ? runData : undefined, 'output', t, language)}
      truncated={runData?.outputTruncated}
      truncatedText={runData?.outputText}
      notice={
        failed ? (
          <p role="alert" className="text-sm text-danger">
            {t('nodeEditorView.output.failed', { error: errorText(runData.output) })}
          </p>
        ) : null
      }
      empty={<p className="text-sm text-muted">{t('nodeEditorView.output.empty')}</p>}
    />
  );
}
