import { useMatterTranslations } from '../i18n';
import { endpointTypeKey, utilityExplanationKey, type EndpointTypeInput } from './endpointType';

type LabelledEndpoint = EndpointTypeInput & { endpointId: number };

/**
 * The one way every screen names a part (a Matter endpoint): its everyday type, the type with its number ("Socket
 * (part 1)") so identical parts can be told apart, and the plain explanation of a utility part.
 */
export function useEndpointLabel() {
  const { t } = useMatterTranslations();
  const typeLabel = (endpoint: EndpointTypeInput) => t(endpointTypeKey(endpoint));
  return {
    typeLabel,
    label: (endpoint: LabelledEndpoint) =>
      t('deviceType.withNumber', { type: typeLabel(endpoint), number: endpoint.endpointId }),
    explanation: (endpoint: EndpointTypeInput) => {
      const key = utilityExplanationKey(endpoint);
      return key ? t(key) : null;
    },
  };
}
