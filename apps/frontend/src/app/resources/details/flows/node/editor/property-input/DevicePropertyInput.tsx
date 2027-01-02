import {
  Autocomplete,
  Description,
  EmptyState,
  Header,
  Label,
  ListBox,
  SearchField,
  useFilter,
  type Key,
} from '@heroui/react';
import { useMemo, useState } from 'react';
import { useTranslationState, type TFunction } from '@attraccess/plugins-frontend-ui';
import { AwaitedDeviceThumbnail } from '../../../../../../devices/shared/AwaitedDeviceThumbnail';
import { useDeviceKind } from '../../../../../../devices/shared/useDeviceKind';
import { useProviderName } from '../../../../../../devices/shared/useProviderName';
import { localizeProperty } from './control-kinds/localizeProperty';
import type { DeviceChoice, Property } from './ScalarPropertyInputs';

interface Props {
  schema: Property<unknown>;
  provider: unknown;
  deviceId: unknown;
  onChange: (device: { provider: string; deviceId: string }) => void;
  isRequired: boolean;
  /** View-only: the device is shown but cannot be changed. */
  isDisabled?: boolean;
  tNodeTranslations: TFunction;
}

const keyOf = (device: { provider: string; deviceId: string }) => `${device.provider}/${device.deviceId}`;

/**
 * The names of the providers that are always there, for when none of their devices is in the list. HTTP and MQTT
 * devices are named in the language of the page by `useProviderName`.
 */
const CORE_PROVIDERS: Readonly<Record<string, string>> = { companion: 'Companion' };

type ProviderName = (device: { provider: string; providerName: string }) => string;

function groupByProvider(devices: readonly DeviceChoice[], nameOf: ProviderName) {
  const groups = new Map<string, { name: string; devices: DeviceChoice[] }>();
  for (const device of devices) {
    const group = groups.get(device.provider) ?? { name: nameOf(device), devices: [] };
    group.devices.push(device);
    groups.set(device.provider, group);
  }
  return [...groups].map(([key, group]) => ({ key, ...group })).sort((a, b) => a.name.localeCompare(b.name));
}

/** `controlKind: 'device'`: every device of every provider, grouped by provider and searchable by name. */
export function DevicePropertyInput(props: Readonly<Props>) {
  const { provider, deviceId, onChange, isRequired, isDisabled = false, tNodeTranslations: t } = props;
  const language = useTranslationState((state) => state.language);
  const schema = localizeProperty(props.schema, language);
  const { contains } = useFilter({ sensitivity: 'base' });
  const [isOpen, setIsOpen] = useState(false);
  const devices = useMemo(() => schema.devices ?? [], [schema.devices]);
  const nameOf = useProviderName();
  const kindOf = useDeviceKind();
  const groups = useMemo(() => groupByProvider(devices, nameOf), [devices, nameOf]);
  const label = schema.title ?? t('nodes.deviceFields.deviceId');

  const hasDevice = typeof deviceId === 'string' && deviceId !== '';
  const selectedKey = hasDevice ? keyOf({ provider: String(provider ?? ''), deviceId }) : null;
  const selected = devices.find((device) => keyOf(device) === selectedKey);
  const providerName =
    groups.find(({ key }) => key === provider)?.name ??
    nameOf({ provider: String(provider), providerName: CORE_PROVIDERS[String(provider)] ?? String(provider) });
  // A device whose provider cannot be asked is not in the list. It stays chosen, and the notice below says why.
  const missing =
    hasDevice && !selected
      ? `${t('nodes.genericConfig.device.unknown', { deviceId })}${provider ? ` · ${providerName}` : ''}`
      : null;

  const choose = (key: Key | null) => {
    if (isDisabled) return;
    const device = devices.find((candidate) => keyOf(candidate) === key);
    if (device) onChange({ provider: device.provider, deviceId: device.deviceId });
  };

  return (
    <Autocomplete
      fullWidth
      selectionMode="single"
      placeholder={t('nodes.genericConfig.device.placeholder')}
      value={selectedKey}
      onChange={(key) => choose(key as Key | null)}
      isOpen={isOpen && !isDisabled}
      onOpenChange={setIsOpen}
      isRequired={isRequired}
      isDisabled={isDisabled}
      data-cy="flow-node-device-select"
    >
      <Label>{label}</Label>
      <Description>{schema.description ?? t('nodes.genericConfig.device.hint')}</Description>
      <Autocomplete.Trigger>
        <Autocomplete.Value>
          {({ defaultChildren }) => {
            if (selected) {
              return (
                <span className="flex min-w-0 items-center gap-2">
                  <AwaitedDeviceThumbnail picture={selected.picture} size="xs" />
                  {/* Wraps: a line that cannot break would widen the whole form to the length of the name. */}
                  <span className="min-w-0 wrap-anywhere">{`${selected.title} · ${kindOf(selected)}`}</span>
                </span>
              );
            }
            return missing ?? defaultChildren;
          }}
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      <Autocomplete.Popover>
        <Autocomplete.Filter filter={contains}>
          <SearchField
            autoFocus
            name="device-search"
            variant="secondary"
            aria-label={t('nodes.genericConfig.device.search')}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t('nodes.genericConfig.device.search')} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={label}
            renderEmptyState={() => <EmptyState>{t('nodes.genericConfig.device.empty')}</EmptyState>}
          >
            {groups.map((group) => (
              <ListBox.Section key={group.key} id={group.key}>
                <Header>{group.name}</Header>
                {group.devices.map((device) => (
                  <ListBox.Item
                    key={keyOf(device)}
                    id={keyOf(device)}
                    textValue={[device.title, nameOf(device), device.kind?.[language]].filter(Boolean).join(' ')}
                  >
                    <AwaitedDeviceThumbnail picture={device.picture} size="xs" />
                    <Label>{device.title}</Label>
                    {device.kind && <Description>{device.kind[language]}</Description>}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox.Section>
            ))}
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
