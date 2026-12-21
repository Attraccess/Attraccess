import { Alert, AlertContent, AlertDescription, AlertIndicator, AlertTitle, Spinner } from '@heroui/react';
import { AlertStatusIcon, Button, useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useFlowContext } from '../context/index';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { isTriggerNodeSchema } from '../isTriggerNodeSchema';
import { useOptionalFlowEditSession } from './flowEditSessionContext';
import { formatClockTime, formatCountdown } from './formatClockTime';
import { useNow } from './useNow';
import de from './de.json';
import en from './en.json';

/** Above the canvas while this page tests it: what the test waits for, and how it ended. */
export function FlowTestCard() {
  const session = useOptionalFlowEditSession();
  const { nodes, nodeSchemasByType, testFlow, loadInputFor } = useFlowContext();
  const { t } = useTranslations({ en, de });
  const { t: tNode, tExists: tNodeExists } = useTranslations({ en: nodesEn, de: nodesDe });
  const language = useTranslationState((state) => state.language);
  const test = session?.test ?? null;
  const isWaiting = test !== null && !test.claimedAt && !test.finishedAt;
  const now = useNow(isWaiting);

  if (!session || !test) return null;
  const titleOf = (type: string | undefined) => {
    if (!type) return '';
    const key = `nodes.${type}.title`;
    return tNodeExists(key) ? tNode(key) : (nodeSchemasByType.get(type)?.label ?? type);
  };
  const triggerTypes = nodes
    .filter((node) => isTriggerNodeSchema(nodeSchemasByType.get(node.type ?? '')))
    .map((n) => n.type);
  const triggers = [...new Set(triggerTypes.map(titleOf))].filter(Boolean).join(', ');
  const targetNode = test.targetNodeId ? nodes.find((node) => node.id === test.targetNodeId) : undefined;
  const target = test.targetNodeId ? titleOf(targetNode?.type) || test.targetNodeId : null;
  const again = () => void (test.targetNodeId ? loadInputFor(test.targetNodeId) : testFlow());
  const againButton = (
    <Button size="sm" variant="secondary" onPress={again} isPending={session.isStartingTest} data-cy="flow-test-again">
      {t('test.again')}
    </Button>
  );
  const warning = <span className="text-xs text-muted">{t('test.warning')}</span>;

  if (test.finishedAt) {
    const time = formatClockTime(test.finishedAt, language);
    const status = test.failed ? 'danger' : 'success';
    const message = test.failed
      ? t('test.failed', { time })
      : target
        ? t('test.inputLoaded', { node: target, time })
        : t('test.finished', { time });
    return (
      <Alert status={status} data-cy="flow-test-result">
        <AlertStatusIcon status={status} />
        <AlertContent>
          <AlertDescription>
            <span className="flex flex-wrap items-center gap-2">
              {message}
              {againButton}
            </span>
          </AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  const remainingMs = Date.parse(test.expiresAt) - now;
  if (isWaiting && remainingMs <= 0) {
    return (
      <Alert status="default" data-cy="flow-test-expired">
        <AlertStatusIcon status="default" />
        <AlertContent>
          <AlertDescription>
            <span className="flex flex-wrap items-center gap-2">
              {t('test.expired')}
              {againButton}
            </span>
          </AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  return (
    <Alert status="accent" data-cy="flow-test-waiting">
      <AlertIndicator>
        <Spinner size="sm" />
      </AlertIndicator>
      <AlertContent>
        <AlertTitle>
          {!isWaiting ? t('test.running') : target ? t('test.waitingForInput', { node: target }) : t('test.waiting')}
        </AlertTitle>
        <AlertDescription>
          <span className="flex flex-col gap-1">
            {isWaiting && (
              <span>
                {triggers ? t('test.triggers', { triggers }) : t('test.noTriggers')} ·{' '}
                <span role="timer">{t('test.countdown', { time: formatCountdown(remainingMs) })}</span>
              </span>
            )}
            {warning}
            <span>
              <Button size="sm" variant="secondary" onPress={() => void session.cancelTest()} data-cy="flow-test-stop">
                {t('test.stop')}
              </Button>
            </span>
          </span>
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}
