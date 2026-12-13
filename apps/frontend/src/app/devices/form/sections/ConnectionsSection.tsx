import { Button } from '@attraccess/plugins-frontend-ui';
import { CableIcon, PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import type { DraftConnection } from '../model/draft';
import { newConnection } from '../model/newItems';
import { replaced } from '../model/replaced';
import { useFormTranslations } from '../useFormTranslations';
import { AvailabilityFields } from './AvailabilityFields';
import { ConnectionCard } from './ConnectionCard';
import { FormSection } from './FormSection';

export function ConnectionsSection() {
  const { t } = useFormTranslations();
  const { draft, change } = useDeviceForm();
  const add = (kind: DraftConnection['kind']) =>
    change((all) => ({ ...all, connections: [...all.connections, newConnection(kind, all.connections)] }));
  return (
    <FormSection icon={<CableIcon className="size-4" />} title={t('connections.title')} intro={t('connections.intro')}>
      {draft.connections.map((connection, index) => (
        <ConnectionCard
          key={connection.uid}
          index={index}
          connection={connection}
          onChange={(next) => change((all) => ({ ...all, connections: replaced(all.connections, next) }))}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        {(['mqtt', 'http'] as const).map((kind) => (
          <Button
            key={kind}
            size="sm"
            variant="secondary"
            onPress={() => add(kind)}
            data-cy={`device-add-connection-${kind}`}
          >
            <PlusIcon className="size-4" />
            {t(kind === 'mqtt' ? 'connections.addMqtt' : 'connections.addHttp')}
          </Button>
        ))}
      </div>
      <AvailabilityFields />
    </FormSection>
  );
}
