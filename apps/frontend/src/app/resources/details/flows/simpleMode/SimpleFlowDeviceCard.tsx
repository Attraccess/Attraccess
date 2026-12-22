import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import type { SimpleFlowAction, SimpleFlowDevice } from '@attraccess/application-models';
import { useTranslationState, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../../components/select/index';
import type { FlowOwner } from '../flowOwner';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { localizeProperty } from '../node/editor/property-input/control-kinds/localizeProperty';
import { DevicePropertyInput } from '../node/editor/property-input/DevicePropertyInput';
import type { Property } from '../node/editor/property-input/index';
import { defaultActionKey } from './defaultActions';
import de from './de.json';
import en from './en.json';
import { SimpleFlowActionEditor } from './SimpleFlowActionEditor';
import { useControlSchema } from './useControlSchema';

interface Props {
  owner: FlowOwner;
  device: SimpleFlowDevice;
  /** The same device and part is already in the list above. */
  isDuplicate?: boolean;
  onChange: (device: SimpleFlowDevice) => void;
  onRemove: () => void;
  onValidityChange: (isValid: boolean) => void;
  /** View-only: the device cannot be changed or removed. */
  isDisabled?: boolean;
}

/** One device of the wizard: which device and part, and what happens to it at the start and at the end of a usage. */
export function SimpleFlowDeviceCard({
  owner,
  device,
  isDuplicate = false,
  onChange,
  onRemove,
  onValidityChange,
  isDisabled = false,
}: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { t: tNode } = useTranslations({ de: nodesDe, en: nodesEn });
  const language = useTranslationState((state) => state.language);
  const hasDevice = device.provider !== '' && device.deviceId !== '';
  const config = useMemo(
    () => ({
      ...(hasDevice ? { provider: device.provider, deviceId: device.deviceId } : {}),
      ...(device.part ? { parts: [device.part] } : {}),
    }),
    [hasDevice, device.provider, device.deviceId, device.part],
  );
  const { schema, isLoading, hasFailed } = useControlSchema(owner, config);

  const partChoices = useMemo(() => {
    const property = schema?.properties.parts as Property<unknown> | undefined;
    if (!property || property.hidden) return [];
    return localizeProperty(property, language)?.items?.oneOf ?? [];
  }, [schema, language]);
  const preselectedPart = useMemo(() => {
    const preselected = (schema?.properties.parts as Property<string[]> | undefined)?.default;
    return Array.isArray(preselected) ? preselected[0] : undefined;
  }, [schema]);
  const actions = useMemo(() => (schema?.properties.action as Property<unknown> | undefined)?.oneOf ?? [], [schema]);
  const actionKeys = useMemo(() => actions.map((choice) => String(choice.const)), [actions]);

  // A device that was just picked starts with the usual on and off actions of its part.
  const needsDefaults = useRef(false);
  const [preset, setPreset] = useState({ start: false, end: false });
  useEffect(() => {
    if (!hasDevice || !schema || isLoading) return;
    if (device.part === '' && preselectedPart) {
      needsDefaults.current = true;
      onChange({ ...device, part: preselectedPart });
      return;
    }
    if (device.part !== '' && needsDefaults.current && actionKeys.length > 0) {
      needsDefaults.current = false;
      const pick = (phase: 'start' | 'end'): SimpleFlowAction | null => {
        const action = defaultActionKey(phase, actionKeys);
        return action ? { action, args: {} } : null;
      };
      setPreset({ start: true, end: true });
      onChange({ ...device, start: pick('start'), end: pick('end') });
    }
  }, [hasDevice, schema, isLoading, device, preselectedPart, actionKeys, onChange]);

  const validity = useRef({ start: true, end: true });
  const report = useCallback(
    (phase: 'start' | 'end') => (isValid: boolean) => {
      validity.current[phase] = isValid;
      onValidityChange(validity.current.start && validity.current.end);
    },
    [onValidityChange],
  );
  const onStartValidity = useMemo(() => report('start'), [report]);
  const onEndValidity = useMemo(() => report('end'), [report]);
  // Both action editors can report in the same render: each change builds on the one before, not on the last render.
  const latest = useRef(device);
  latest.current = device;
  const change = useCallback(
    (phase: 'start' | 'end', action: SimpleFlowAction | null) => {
      const current = latest.current;
      if (action?.action !== current[phase]?.action) setPreset((preset) => ({ ...preset, [phase]: false }));
      latest.current = { ...current, [phase]: action };
      onChange(latest.current);
    },
    [onChange],
  );
  const onStart = useCallback((start: SimpleFlowAction | null) => change('start', start), [change]);
  const onEnd = useCallback((end: SimpleFlowAction | null) => change('end', end), [change]);

  const deviceProperty = schema?.properties.deviceId;
  const picked = device.part !== '';
  return (
    // A bordered group, not a Card: fields on a Card surface lose their fill (ATT-294).
    <div className="flex flex-col gap-4 rounded-xl border border-separator p-4" data-cy="simple-flow-device">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {deviceProperty ? (
            <DevicePropertyInput
              isRequired
              isDisabled={isDisabled}
              tNodeTranslations={tNode}
              schema={deviceProperty}
              provider={device.provider}
              deviceId={device.deviceId}
              onChange={({ provider, deviceId }) => {
                needsDefaults.current = false;
                onChange({ provider, deviceId, part: '', start: null, end: null });
              }}
            />
          ) : (
            <p className="text-sm text-muted">{hasFailed ? t('device.loadFailed') : t('device.loading')}</p>
          )}
        </div>
        <Button
          isIconOnly
          variant="danger-soft"
          onPress={onRemove}
          isDisabled={isDisabled}
          aria-label={t('device.remove')}
          data-cy="simple-flow-device-remove"
        >
          <Trash2Icon size={16} />
        </Button>
      </div>
      {partChoices.length > 1 && (
        <Select
          fullWidth
          label={t('device.part')}
          isDisabled={isDisabled}
          value={device.part}
          onChange={(part) => {
            needsDefaults.current = true;
            onChange({ ...device, part, start: null, end: null });
          }}
          items={partChoices.map((choice) => ({
            key: String(choice.const),
            label: choice.title ?? String(choice.const),
          }))}
          data-cy="simple-flow-part-select"
        />
      )}
      {picked && (
        <div className="grid gap-4 md:grid-cols-2">
          <SimpleFlowActionEditor
            owner={owner}
            phase="start"
            device={device}
            actions={actions}
            value={device.start}
            isPreset={preset.start}
            onChange={onStart}
            onValidityChange={onStartValidity}
            isDisabled={isDisabled}
          />
          <SimpleFlowActionEditor
            owner={owner}
            phase="end"
            device={device}
            actions={actions}
            value={device.end}
            isPreset={preset.end}
            onChange={onEnd}
            onValidityChange={onEndValidity}
            isDisabled={isDisabled}
          />
        </div>
      )}
      {isDuplicate && (
        <p className="text-sm text-danger" role="alert">
          {t('device.duplicate')}
        </p>
      )}
      {picked && !device.start && !device.end && (
        <p className="text-sm text-danger" role="alert">
          {t('device.needsAction')}
        </p>
      )}
    </div>
  );
}
