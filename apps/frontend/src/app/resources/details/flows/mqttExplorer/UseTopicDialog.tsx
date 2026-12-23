import {
  Description,
  Form,
  Input,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  Radio,
  RadioGroup,
  TextField,
} from '@heroui/react';
import { useContext, useMemo, useState, type FormEvent } from 'react';
import { Button, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { MqttDeviceDefinition } from '@attraccess/application-models';
import { useMqttDevicesGetAll, type ApiError } from '@attraccess/react-query-client';
import { Select } from '../../../../../components/select';
import { useToastMessage } from '../../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import type { ExplorerMessage } from '../../../../mqtt/explorer/MqttMessageExplorer';
import { FitViewOptionsContext } from '../canvas/fitViewOptionsContext';
import { useFlowLayoutActions } from '../canvas/useFlowLayoutActions';
import { useFlowContext } from '../context/index';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { readCustomDeviceIds } from './mqttNodes';
import { payloadValues, type ValueType } from '../../../../mqtt/explorer/payloadValues';
import { StateFields } from './StateFields';
import { ResetNotice } from './ResetNotice';
import {
  fitsTopic,
  newNodeTypeFor,
  settingsToReset,
  topicNodeData,
  type TopicKind,
  type TopicTarget,
} from './topicNodes';
import { isOnServer } from './topicDefinition';
import { useSaveTopicToDevice } from './useSaveTopicToDevice';
import de from './de.json';
import en from './en.json';

const NEW = 'new';

interface Props {
  serverId: number;
  message: ExplorerMessage;
  onClose: () => void;
}

const lastLevel = (topic: string) => topic.split('/').filter(Boolean).at(-1) ?? topic;

/** Makes a received topic an event or a state of a device and lets a node of the open flow use it. */
export function UseTopicDialog({ serverId, message, onClose }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const { t: tNode } = useTranslations({ en: nodesEn, de: nodesDe });
  const toast = useToastMessage();
  const { nodes, updateNodeData } = useFlowContext();
  const { addStartNode } = useFlowLayoutActions(useContext(FitViewOptionsContext));
  const { data: allDevices } = useMqttDevicesGetAll();
  // An MQTT device uses one MQTT server: a topic of this one goes to a device on it, or to a new one.
  const devices = useMemo(
    () => (allDevices ?? []).filter(({ definition }) => isOnServer(definition as MqttDeviceDefinition, serverId)),
    [allDevices, serverId],
  );
  const save = useSaveTopicToDevice();

  const values = useMemo(() => payloadValues(message.payload), [message.payload]);
  const usedDeviceIds = useMemo(() => readCustomDeviceIds(nodes), [nodes]);
  const [pickedDevice, setPickedDevice] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [as, setAs] = useState<TopicTarget['as']>('event');
  const [name, setName] = useState(() => lastLevel(message.topic));
  const [valueIndex, setValueIndex] = useState(0);
  const [type, setType] = useState<ValueType>(values[0].type);
  const [unit, setUnit] = useState('');
  const [pickedNode, setPickedNode] = useState(NEW);
  const [isPending, setIsPending] = useState(false);

  // The device this flow already works with is the likeliest one.
  const suggested = devices.find(({ id }) => usedDeviceIds.includes(id))?.id ?? NEW;
  const deviceKey = pickedDevice ?? suggested;
  const device = devices.find(({ id }) => id === deviceKey);
  const usableNodes = nodes.filter((node) => fitsTopic(as, node));
  const node = usableNodes.find(({ id }) => id === pickedNode);
  const kind: TopicKind = as === 'event' ? { as } : { as, type };
  const canSubmit = name.trim() !== '' && (device !== undefined || deviceName.trim() !== '');

  const chooseValue = (index: number) => {
    setValueIndex(index);
    setType(values[index].type);
    const { path } = values[index];
    // Quoted keys read better without their brackets: `meter["1.8.0"]` becomes `meter 1.8.0`.
    if (path) setName(path.replace(/\[(["'])(.*?)\1\]/g, ' $2').trim());
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || isPending) return;
    setIsPending(true);
    try {
      const base = { serverId, topic: message.topic, name: name.trim() };
      const saved = await save(
        device ?? { name: deviceName.trim() },
        as === 'event'
          ? { ...base, as }
          : { ...base, as, path: values[valueIndex].path, type, unit: unit.trim() || null },
      );
      if (node) updateNodeData(node.id, topicNodeData(saved, kind, node.data));
      else addStartNode(newNodeTypeFor(as), topicNodeData(saved, kind));
      toast.success({ title: t('useTopic.done'), description: t('useTopic.doneDescription') });
      onClose();
    } catch (error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
      setIsPending(false);
    }
  };

  return (
    <StandardModal isOpen onOpenChange={(open) => !open && onClose()} data-cy="use-topic-dialog">
      {() => (
        <Form onSubmit={submit} className="contents">
          <ModalHeader>
            <ModalHeading>{t('useTopic.title')}</ModalHeading>
          </ModalHeader>
          <ModalBody className="flex flex-col gap-4">
            <p className="wrap-anywhere text-sm">{t('useTopic.topic', { topic: message.topic })}</p>
            <Select
              label={t('useTopic.device')}
              value={deviceKey}
              onChange={(key) => setPickedDevice(String(key))}
              items={[
                ...devices.map(({ id, name: label }) => ({ key: id, label })),
                { key: NEW, label: t('useTopic.newDevice') },
              ]}
              data-cy="use-topic-device"
            />
            {!device && (
              <TextField value={deviceName} onChange={setDeviceName} isRequired fullWidth maxLength={200}>
                <Label>{t('useTopic.deviceName')}</Label>
                <Input data-cy="use-topic-device-name" />
              </TextField>
            )}
            <RadioGroup value={as} onChange={(value) => setAs(value as TopicTarget['as'])}>
              <Label>{t('useTopic.as')}</Label>
              {(['event', 'state'] as const).map((option) => (
                <Radio key={option} value={option}>
                  <Radio.Content>
                    <Radio.Control>
                      <Radio.Indicator />
                    </Radio.Control>
                    <Label>{t(`useTopic.${option}`)}</Label>
                  </Radio.Content>
                  <Description>{t(`useTopic.${option}Hint`)}</Description>
                </Radio>
              ))}
            </RadioGroup>
            {as === 'state' && (
              <StateFields
                values={values}
                valueIndex={valueIndex}
                onValueIndexChange={chooseValue}
                type={type}
                onTypeChange={setType}
                unit={unit}
                onUnitChange={setUnit}
              />
            )}
            <TextField value={name} onChange={setName} isRequired fullWidth maxLength={200}>
              <Label>{t('useTopic.name')}</Label>
              <Input data-cy="use-topic-name" />
            </TextField>
            {usableNodes.length > 0 && (
              <Select
                label={t('useTopic.node')}
                value={node ? pickedNode : NEW}
                onChange={(key) => setPickedNode(String(key))}
                items={[
                  { key: NEW, label: t('useTopic.newNode') },
                  ...usableNodes.map(({ id, type: nodeType, data }) => ({
                    key: id,
                    label: [tNode(`nodes.${nodeType}.title`), data.label].filter(Boolean).join(' · '),
                  })),
                ]}
                data-cy="use-topic-node"
              />
            )}
            {node && <ResetNotice settings={settingsToReset(node.data, kind)} />}
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onPress={onClose} isDisabled={isPending}>
              {t('useTopic.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isDisabled={!canSubmit}
              isPending={isPending}
              data-cy="use-topic-submit"
            >
              {t('useTopic.submit')}
            </Button>
          </ModalFooter>
        </Form>
      )}
    </StandardModal>
  );
}
