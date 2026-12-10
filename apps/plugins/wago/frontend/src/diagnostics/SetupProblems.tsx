import { AlertStatusIcon } from '@attraccess/plugins-frontend-ui';
import { Alert, Link } from '@heroui/react';
import type { WagoResourceDiagnostics } from '../../../diagnostics-types';
import { useWagoTranslations } from '../i18n';
import { controllerPath, nodeProblems } from './resourceDiagnosticsModel';

/** Silent when the WAGO setup is healthy; only surfaces actionable problems. */
export function SetupProblems({ resourceId, data }: Readonly<{ resourceId: number; data: WagoResourceDiagnostics }>) {
  const { t } = useWagoTranslations();
  const controllers = data.controllers
    .map((controller) => ({ ...controller, nodes: nodeProblems(controller) }))
    .filter((controller) => controller.unavailable || controller.nodes.length || controller.referencesTruncated);
  if (!controllers.length && !data.invalidControllerReferences && !data.truncated) return null;

  return (
    <Alert status="warning" aria-label={t('diagnostics.resourceTitle')}>
      <AlertStatusIcon status="warning" />
      <Alert.Content className="wg:min-w-0 wg:break-words">
        <Alert.Title>{t('diagnostics.resourceAttention')}</Alert.Title>
        <Alert.Description>{t('diagnostics.resourceDescription')}</Alert.Description>
        <ul className="wg:mt-2 wg:flex wg:flex-col wg:gap-2 wg:text-sm">
          {controllers.map((controller) => (
            <li key={controller.controllerId}>
              <Link href={controllerPath(controller.controllerId)}>{controller.name}</Link>
              {controller.unavailable && <span>{t('diagnostics.controllerUnavailable')}</span>}
              {controller.referencesTruncated && <span>{t('diagnostics.lookupIncomplete')}</span>}
              {controller.nodes.length > 0 && (
                <ul className="wg:mt-1 wg:flex wg:flex-col wg:gap-1">
                  {controller.nodes.map((node) => (
                    <li key={node.nodeId}>
                      <Link href={node.href}>{node.nodeId}</Link>
                      {node.channelId && <span className="wg:text-muted"> ({node.channelId})</span>}:{' '}
                      {node.invalid && t('diagnostics.channelMissing')}
                      {node.invalid && node.conflict && '; '}
                      {node.conflict && (
                        <>
                          {t('diagnostics.alsoSwitched')}{' '}
                          {node.conflictResources.map((resource, index) => (
                            <span key={`${resource.id}-${resource.flowId}`}>
                              {index > 0 && ', '}
                              <Link href={`/resources/${resource.id}/flows/${resource.flowId}`}>
                                {t('diagnostics.resourceFlow', {
                                  resource: resource.name,
                                  flow: resource.flowName ?? `#${resource.flowId}`,
                                })}
                              </Link>
                            </span>
                          ))}
                          {node.conflictFlows.map((flow, index) => (
                            <span key={`flow-${flow.id}`}>
                              {(index > 0 || node.conflictResources.length > 0) && ', '}
                              <Link href={`/devices/flows/${flow.id}`}>
                                {t('diagnostics.globalFlow', { flow: flow.name ?? `#${flow.id}` })}
                              </Link>
                            </span>
                          ))}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {data.invalidControllerReferences > 0 && (
            <li>
              {t('diagnostics.invalidControllers', { count: data.invalidControllerReferences })}{' '}
              <Link href={`/resources/${resourceId}/flows`}>{t('diagnostics.openFlow')}</Link>
            </li>
          )}
          {data.truncated && <li>{t('diagnostics.tooMany')}</li>}
        </ul>
      </Alert.Content>
    </Alert>
  );
}
