import {
  Accordion,
  AccordionBody,
  AccordionHeading,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@heroui/react';
import { useState } from 'react';
import { CLUSTER } from '../../../shared/profiles';
import { useMatterTranslations } from '../i18n';
import type { EndpointStateResponse, MatterNodeDetail } from './api';
import { EndpointProvenance } from './EndpointProvenance';
import { hexId as hex } from './hexId';

const KNOWN_CLUSTERS = new Set<number>(Object.values(CLUSTER));

function raw(node: MatterNodeDetail): string {
  return JSON.stringify(
    {
      id: node.id,
      nodeId: node.nodeId,
      fabric: node.fabric,
      identity: {
        vendorId: node.identity.vendorId,
        productId: node.identity.productId,
        uniqueId: node.identity.uniqueId,
      },
      endpoints: node.endpoints.map((endpoint) => ({
        id: endpoint.id,
        endpointId: endpoint.endpointId,
        parentEndpointId: endpoint.parentEndpointId,
        deviceTypes: endpoint.deviceTypes.map((type) => ({
          deviceTypeId: hex(type.deviceTypeId),
          revision: type.revision,
        })),
        clusters: endpoint.clusters.map((cluster) => ({
          clusterId: hex(cluster.clusterId),
          role: cluster.role,
          revision: cluster.revision,
          featureMap: cluster.featureMap,
          attributeIds: cluster.attributeIds.map(hex),
          acceptedCommandIds: cluster.acceptedCommandIds.map(hex),
        })),
        capabilities: endpoint.capabilities,
        // Server clusters no standard profile reads: what a device offers that Attraccess does not show yet.
        unsupportedClusters: endpoint.clusters
          .filter((cluster) => cluster.role === 'server' && !KNOWN_CLUSTERS.has(cluster.clusterId))
          .map((cluster) => hex(cluster.clusterId)),
        profiles: endpoint.profiles.map((profile) => ({
          key: profile.key,
          variant: profile.variant,
          support: profile.support,
          tested: profile.tested,
          missing: profile.missing,
        })),
      })),
    },
    null,
    2,
  );
}

/**
 * Raw device types, cluster, attribute and command IDs, the capabilities and matched profiles JSON with the clusters no
 * profile reads, and where each capability value came from: for support and development, never part of a normal
 * workflow. Collapsed by default, and the content is not even rendered until it is opened. The provenance comes from
 * `endpointStates`, the state the endpoint cards loaded: Diagnostics opens no request or subscription of its own.
 */
export function DiagnosticsSection({
  node,
  endpointStates,
}: Readonly<{ node: MatterNodeDetail; endpointStates: ReadonlyMap<string, EndpointStateResponse> }>) {
  const { t } = useMatterTranslations();
  const [open, setOpen] = useState(false);
  return (
    <section data-cy="matter-diagnostics">
      <Accordion
        expandedKeys={open ? new Set(['diagnostics']) : new Set()}
        onExpandedChange={(keys) => setOpen(keys.has('diagnostics'))}
      >
        <AccordionItem id="diagnostics">
          <AccordionHeading>
            <AccordionTrigger data-cy="matter-diagnostics-toggle">{t('devices.diagnostics.title')}</AccordionTrigger>
          </AccordionHeading>
          <AccordionPanel>
            <AccordionBody>
              {open && (
                <div className="mt:flex mt:flex-col mt:gap-2">
                  <p className="mt:text-sm mt:text-muted">{t('devices.diagnostics.text')}</p>
                  <pre
                    className="mt:max-h-96 mt:overflow-auto mt:rounded-lg mt:bg-surface-secondary mt:p-3 mt:text-xs"
                    data-cy="matter-diagnostics-json"
                  >
                    {raw(node)}
                  </pre>
                  {node.endpoints.map((endpoint) => (
                    <EndpointProvenance
                      key={endpoint.id}
                      state={endpointStates.get(endpoint.id)}
                      endpointId={endpoint.endpointId}
                    />
                  ))}
                </div>
              )}
            </AccordionBody>
          </AccordionPanel>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
