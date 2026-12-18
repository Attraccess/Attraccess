import { useEffect, useRef } from 'react';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useGetOneResourceById, useGetSharedMachineFlowWarnings } from '@attraccess/react-query-client';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';

interface Props {
  resourceId: number;
  flowId: number;
  /** Changes with every saved canvas, so the warning follows what is saved. */
  canvasVersion: unknown;
}

/**
 * On a machine that several people can use at once, a device switched at the end of a session goes off while others
 * still work: the shared-machine check finds that in a wizard flow too, and only the canvas can avoid it.
 */
export function SimpleFlowSharedMachineWarning({ resourceId, flowId, canvasVersion }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const isShared = (resource?.maxParallelSessions ?? 1) > 1;
  const { data: warnings, refetch } = useGetSharedMachineFlowWarnings({ path: { resourceId } }, undefined, {
    enabled: isShared,
  });
  // The query fetches by itself on mount; a later save asks again.
  const seen = useRef(canvasVersion);
  useEffect(() => {
    if (seen.current === canvasVersion) return;
    seen.current = canvasVersion;
    if (isShared) void refetch();
  }, [canvasVersion, isShared, refetch]);

  const affected = warnings?.some((warning) => warning.flowScope === 'resource' && warning.flowId === flowId);
  if (!isShared || !affected) return null;
  return (
    <Alert status="warning" data-cy="simple-flow-shared-machine">
      <AlertStatusIcon status="warning" />
      <AlertContent>
        <AlertTitle>{t('sharedMachine.title')}</AlertTitle>
        <AlertDescription>{t('sharedMachine.description')}</AlertDescription>
      </AlertContent>
    </Alert>
  );
}
