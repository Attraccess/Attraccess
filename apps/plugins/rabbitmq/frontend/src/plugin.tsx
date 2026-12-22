// RabbitMQ management plugin — frontend half.
//
// Contributes a "RabbitMQ" badge in the MQTT server list and a
// connection-status panel in the MQTT server detail view, both driven by the
// plugin's backend detection endpoint. The host stays RabbitMQ-agnostic — it
// only exposes the generic slots and renders whatever we contribute.
import './styles.css';
import type {
  AttraccessFrontendPlugin,
  AttraccessFrontendPluginAuthData,
  PluginSlotContribution,
} from '@attraccess/plugins-frontend-sdk';
import { Spinner } from '@heroui/react';
import type { IPluginStore } from 'react-pluggable';
import { useDetection } from './detection/detection';
import { RabbitmqListBadge } from './users/RabbitmqListBadge';
import { RabbitmqStatusPanel } from './detection/RabbitmqStatusPanel';
import { RabbitmqUserPanel } from './users/RabbitmqUserPanel';
import { RabbitmqConnectionsPanel } from './connections/RabbitmqConnectionsPanel';
import { RabbitmqStatsPanel } from './stats/RabbitmqStatsPanel';
import { RabbitmqNotDetectedCard } from './detection/RabbitmqNotDetectedCard';
import { useRabbitmqTranslations } from './i18n';
import { useCapabilities } from './capabilities';
import { setRabbitmqAuthData, useCanViewBroker } from './access';

// Host slot ids exposed by the MQTT UI. The SDK is vendor-agnostic and does not
// export them, and the host owns them in apps/frontend (which a plugin cannot
// import) — so a plugin restates them, exactly like it restates a route `path`
// it links to. Both slots receive `{ mqttServerId }`.
const MQTT_SERVER_DETAIL_SLOT = 'mqtt.server.detail';
const MQTT_SERVER_LIST_ROW_SLOT = 'mqtt.server.list.row';

// The context shape the host documents for both MQTT slots.
interface MqttServerSlotContext {
  mqttServerId: number;
  [key: string]: unknown;
}

// Data panels behind working management credentials. The live message explorer
// is a core MQTT feature and lives outside this slot.
function RabbitmqDataPanels({ mqttServerId, canManage }: { mqttServerId: number; canManage: boolean }) {
  return (
    <>
      <RabbitmqConnectionsPanel mqttServerId={mqttServerId} canManage={canManage} />
      <RabbitmqStatsPanel mqttServerId={mqttServerId} />
    </>
  );
}

// Everything the plugin contributes to the MQTT server detail view: the connection-status panel (ATT-521), users
// (ATT-522), connections (ATT-523), and broker stats (ATT-524). When no RabbitMQ broker is detected the slot says why
// instead of staying empty (ATT-1695): the address it probed, the error, and the management port to correct.
// Returns null (no wrapper element) for users without `rabbitmq.broker.read`.
export function RabbitmqDetailSlot({ mqttServerId }: { mqttServerId: number }) {
  return useCanViewBroker() ? <RabbitmqDetailPanels mqttServerId={mqttServerId} /> : null;
}

function RabbitmqDetailPanels({ mqttServerId }: { mqttServerId: number }) {
  const { result, loading, error, refresh } = useDetection(mqttServerId);
  const { canManage } = useCapabilities();
  const { t } = useRabbitmqTranslations();

  if (!result && loading) {
    return (
      <div className="rmq:flex rmq:w-full rmq:items-center rmq:gap-2" data-cy={`rabbitmq-detecting-${mqttServerId}`}>
        <Spinner size="sm" />
        <span className="rmq:text-sm rmq:text-default-500">{t('notDetected.detecting')}</span>
      </div>
    );
  }

  if (!result?.isRabbitMQ) {
    return (
      <RabbitmqNotDetectedCard
        mqttServerId={mqttServerId}
        result={result}
        loading={loading}
        error={error}
        canManage={canManage}
        refresh={refresh}
      />
    );
  }

  // Keyed by server: switching servers remounts every panel, so none of them
  // ever shows the previous server's data.
  return (
    <div key={mqttServerId} className="rmq:flex rmq:flex-col rmq:gap-4 rmq:w-full">
      <RabbitmqStatusPanel mqttServerId={mqttServerId} canManage={canManage} />
      <RabbitmqUserPanel mqttServerId={mqttServerId} canManage={canManage} />
      {result.authOk && <RabbitmqDataPanels mqttServerId={mqttServerId} canManage={canManage} />}
    </div>
  );
}

export default class RabbitmqPlugin implements AttraccessFrontendPlugin {
  getPluginName(): string {
    return 'rabbitmq-plugin@0.2.1';
  }

  getDependencies(): string[] {
    return [];
  }

  init(_store: IPluginStore): void {
    // No setup needed.
  }

  activate(): void {
    // Called when the plugin is installed into the store.
  }

  deactivate(): void {
    // Called when the plugin is uninstalled.
  }

  onApiAuthStateChange(authData: null | AttraccessFrontendPluginAuthData): void {
    // Requests use relative `/api` URLs with session cookies; the auth state only decides what is shown.
    setRabbitmqAuthData(authData);
  }

  onApiEndpointChange(_endpoint: string): void {
    // no-op
  }

  // Contribute UI into the host's generic MQTT slots. Each contribution is
  // scoped to one server via the host-supplied `{ mqttServerId }` context and
  // shows the RabbitMQ status of that server.
  getSlotContributions(): PluginSlotContribution[] {
    const contributions: PluginSlotContribution<MqttServerSlotContext>[] = [
      {
        slotId: MQTT_SERVER_DETAIL_SLOT,
        key: 'rabbitmq-mqtt-detail',
        // Status first, user management below it (ATT-522); a server without a detected broker gets the reason.
        render: (context) => <RabbitmqDetailSlot mqttServerId={context.mqttServerId} />,
      },
      {
        slotId: MQTT_SERVER_LIST_ROW_SLOT,
        key: 'rabbitmq-mqtt-list-row',
        render: (context) => <RabbitmqListBadge mqttServerId={context.mqttServerId} />,
      },
    ];
    return contributions;
  }
}
