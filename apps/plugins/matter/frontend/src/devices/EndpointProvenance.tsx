import { Spinner } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import { hexId } from './hexId';
import { useEndpointState } from './useEndpointState';

/** Where each capability value of one endpoint came from (cluster, attribute, raw value): diagnostics only. */
export function EndpointProvenance({ endpointRef, endpointId }: Readonly<{ endpointRef: string; endpointId: number }>) {
  const { t } = useMatterTranslations();
  const state = useEndpointState(endpointRef, true);
  const capabilities = state.data?.capabilities ?? [];
  if (state.loading) return <Spinner size="sm" />;
  if (capabilities.length === 0) return null;
  const provenance = capabilities.map((capability) => ({
    profile: capability.key,
    values: capability.values.map((value) => ({
      key: value.key,
      raw: value.raw && {
        ...value.raw,
        clusterId: hexId(value.raw.clusterId),
        attributeId: hexId(value.raw.attributeId),
      },
    })),
  }));
  return (
    <div className="mt:flex mt:flex-col mt:gap-1" data-cy="matter-diagnostics-provenance">
      <p className="mt:text-sm mt:font-medium">{t('devices.diagnostics.provenance', { number: endpointId })}</p>
      <pre className="mt:max-h-96 mt:overflow-auto mt:rounded-lg mt:bg-surface-secondary mt:p-3 mt:text-xs">
        {JSON.stringify(provenance, null, 2)}
      </pre>
    </div>
  );
}
