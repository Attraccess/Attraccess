import { useMatterTranslations } from '../i18n';
import type { EndpointStateResponse } from './api';
import { hexId } from './hexId';

/**
 * Where each capability value of one endpoint came from (cluster, attribute, raw value): diagnostics only. It shows the
 * state the endpoint card already loaded and follows live; nothing when that card has not loaded any.
 */
export function EndpointProvenance({
  state,
  endpointId,
}: Readonly<{ state: EndpointStateResponse | undefined; endpointId: number }>) {
  const { t } = useMatterTranslations();
  if (!state || state.capabilities.length === 0) return null;
  const provenance = state.capabilities.map((capability) => ({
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
