import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AlertContent, AlertDescription, Button, Checkbox, Description, Spinner } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { nanoid } from 'nanoid';
import {
  fromGraph,
  simpleFlowCardOfNode,
  toGraph,
  type SimpleFlowConfig,
  type SimpleFlowDevice,
} from '@attraccess/application-models';
import type { ResourceFlowSaveDto } from '@attraccess/react-query-client';
import { AlertStatusIcon, useMotionLevel } from '@attraccess/plugins-frontend-ui';
import { useSearchParams } from 'react-router-dom';
import { useToastMessage } from '../../../../../components/toastProvider';
import { FlowUnsavedChangesGuard } from '../FlowUnsavedChangesGuard';
import { useFlowCanvasQuery, useSaveFlowCanvas, type FlowOwner } from '../flowOwner';
import type { EditorBridge } from '../editorBridge';
import { LOCATED_MS } from '../located';
import { useMissingNodeNotice } from '../useMissingNodeNotice';
import { SimpleFlowDeviceCard } from './SimpleFlowDeviceCard';
import { SimpleFlowSharedMachineWarning } from './SimpleFlowSharedMachineWarning';
import { SimpleFlowValidationAlert } from './SimpleFlowValidationAlert';
import { useSimpleModeTranslations } from './useSimpleModeTranslations';

interface Row {
  rowId: string;
  device: SimpleFlowDevice;
  isValid: boolean;
}

const emptyDevice = (): SimpleFlowDevice => ({ provider: '', deviceId: '', part: '', start: null, end: null });
const newRow = (device: SimpleFlowDevice = emptyDevice()): Row => ({ rowId: nanoid(), device, isValid: true });
const isChosen = ({ device }: Row) => device.provider !== '' && device.deviceId !== '';
const isComplete = ({ device, isValid }: Row) =>
  isChosen({ device } as Row) && device.part !== '' && isValid && !!(device.start || device.end);
const partKeyOf = ({ device }: Row) => `${device.provider}/${device.deviceId}/${device.part}`;
/** The same value with its object keys sorted: the database gives arguments back in an order of its own. */
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted((value as Record<string, unknown>)[key])]),
  );
};
/** What a configuration saves: the order of the devices aside, and no health monitoring without a device. */
const keyOf = (devices: SimpleFlowDevice[], healthMonitoring: boolean) =>
  JSON.stringify({
    devices: devices.map((device) => JSON.stringify(sorted(device))).sort(),
    healthMonitoring: healthMonitoring && devices.length > 0,
  });

interface Props {
  owner: Extract<FlowOwner, { kind: 'resource' }>;
  bridge: EditorBridge;
  /** The stored graph does not fit the wizard (any more): the page opens the canvas. */
  onNotFitting: () => void;
}

/** Simple mode: which devices a resource switches when a usage starts and ends, and whether it watches their health. */
export function SimpleFlowWizard({ owner, bridge, onNotFitting }: Readonly<Props>) {
  const { t, tExists } = useSimpleModeTranslations();
  const toast = useToastMessage();
  const { data: canvas, isError, isFetching } = useFlowCanvasQuery(owner);
  const { saveAsync, isPending } = useSaveFlowCanvas(owner, {
    onError: (error) => toast.apiError({ error, t, tExists, baseTranslationKey: 'api' }),
  });
  const reading = useMemo(() => (canvas ? fromGraph(canvas) : null), [canvas]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [healthMonitoring, setHealthMonitoring] = useState(false);

  const filled = useRef(false);
  const reported = useRef(false);
  useEffect(() => {
    if (!reading) return;
    if (reading.removed.length > 0) {
      // Only what the server holds now counts: a canvas from before a trim, or from another tab, may be refetching.
      if (!isFetching && !reported.current) {
        reported.current = true;
        onNotFitting();
      }
      return;
    }
    // The wizard starts from what is saved; later saves leave the form as it is.
    if (filled.current) return;
    filled.current = true;
    setRows(reading.config.devices.length > 0 ? reading.config.devices.map((device) => newRow(device)) : [newRow()]);
    setHealthMonitoring(reading.config.healthMonitoring);
  }, [reading, isFetching, onNotFitting]);

  // A link from a device page (?node=) leads to the card of the node: scrolled to and ringed for a while. Only view
  // state: nothing of the form changes.
  const nodeId = useSearchParams()[0].get('node');
  const tellMissing = useMissingNodeNotice();
  const { level } = useMotionLevel();
  const [located, setLocated] = useState<string | null>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const locatedNode = useRef<string | null>(null);
  useEffect(() => {
    if (!nodeId) {
      locatedNode.current = null;
      return;
    }
    if (!rows || !canvas || reading?.removed.length !== 0 || locatedNode.current === nodeId) return;
    locatedNode.current = nodeId;
    const card = simpleFlowCardOfNode(canvas, nodeId);
    const row = card
      ? rows.find(
          ({ device }) =>
            device.provider === card.provider &&
            device.deviceId === card.deviceId &&
            (card.part === null || device.part === card.part),
        )
      : undefined;
    if (row) setLocated(row.rowId);
    else tellMissing(nodeId);
  }, [nodeId, rows, canvas, reading, tellMissing]);
  useEffect(() => {
    if (located === null) return;
    cards.current.get(located)?.scrollIntoView?.({ behavior: level === 'off' ? 'auto' : 'smooth', block: 'center' });
    const timer = setTimeout(() => setLocated(null), LOCATED_MS);
    return () => clearTimeout(timer);
  }, [located, level]);

  const chosen = useMemo(() => (rows ?? []).filter(isChosen), [rows]);
  const devices = useMemo(() => chosen.map(({ device }) => device), [chosen]);
  const isDirty =
    reading !== null &&
    rows !== null &&
    keyOf(devices, healthMonitoring) !== keyOf(reading.config.devices, reading.config.healthMonitoring);
  // A device and part can only be there once: the graph of two of them would not be a simple flow.
  const duplicates = useMemo(() => {
    const seen = new Set<string>();
    const rowIds = new Set<string>();
    for (const row of chosen.filter(({ device }) => device.part !== '')) {
      const key = partKeyOf(row);
      if (seen.has(key)) rowIds.add(row.rowId);
      seen.add(key);
    }
    return rowIds;
  }, [chosen]);
  const canSave = rows !== null && duplicates.size === 0 && chosen.every(isComplete);

  const save = useCallback(async () => {
    if (!canvas || !canSave) throw new Error('The wizard is incomplete');
    const config: SimpleFlowConfig = { devices, healthMonitoring };
    await saveAsync(toGraph(config, canvas, { newId: nanoid }) as ResourceFlowSaveDto);
  }, [canvas, canSave, devices, healthMonitoring, saveAsync]);

  useEffect(() => {
    bridge.current = { isDirty, canSave, save };
    return () => {
      bridge.current = null;
    };
  }, [bridge, isDirty, canSave, save]);

  const update = useCallback(
    (rowId: string, patch: Partial<Row>) =>
      setRows((current) => {
        const rows = current ?? [];
        // A patch that changes nothing keeps the state, or the cards' effects would re-render the wizard forever.
        const unchanged = rows.some(
          (row) => row.rowId === rowId && (Object.keys(patch) as (keyof Row)[]).every((key) => row[key] === patch[key]),
        );
        if (unchanged) return rows;
        return rows.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row));
      }),
    [],
  );

  if (isError && !canvas) {
    return (
      <Alert status="danger" data-cy="simple-flow-load-error">
        <AlertStatusIcon status="danger" />
        <AlertContent>
          <AlertDescription>{t('loadError')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }
  if (!rows || !reading || reading.removed.length > 0) {
    return (
      <div className="flex items-center justify-center p-8">
        <Spinner color="accent" />
      </div>
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4 pb-8" data-cy="simple-flow-wizard">
      <FlowUnsavedChangesGuard isDirty={isDirty} />
      <div>
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted">{t('description')}</p>
      </div>
      {canvas && <SimpleFlowValidationAlert owner={owner} canvas={canvas} />}
      <SimpleFlowSharedMachineWarning resourceId={owner.resourceId} flowId={owner.flowId} canvasVersion={canvas} />
      {rows.map((row) => (
        <div
          key={row.rowId}
          ref={(element) => {
            if (element) cards.current.set(row.rowId, element);
            else cards.current.delete(row.rowId);
          }}
          data-located={located === row.rowId ? 'true' : undefined}
        >
          <SimpleFlowDeviceCard
            owner={owner}
            device={row.device}
            isDuplicate={duplicates.has(row.rowId)}
            onChange={(device) => update(row.rowId, { device })}
            onValidityChange={(isValid) => update(row.rowId, { isValid })}
            onRemove={() =>
              setRows((current) => {
                const rest = (current ?? []).filter(({ rowId }) => rowId !== row.rowId);
                return rest.length > 0 ? rest : [newRow()];
              })
            }
          />
        </div>
      ))}
      <div>
        <Button
          variant="secondary"
          onPress={() => setRows((current) => [...(current ?? []), newRow()])}
          data-cy="simple-flow-add-device"
        >
          <PlusIcon size={16} />
          {t('addDevice')}
        </Button>
      </div>
      <Checkbox isSelected={healthMonitoring} onChange={setHealthMonitoring} data-cy="simple-flow-health">
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          {t('health.label')}
        </Checkbox.Content>
        <Description>{t('health.help')}</Description>
      </Checkbox>
      <div>
        <Button
          variant="primary"
          isDisabled={!isDirty || !canSave}
          isPending={isPending}
          onPress={() => void save().catch(() => undefined)}
          data-cy="simple-flow-save"
        >
          {t('save')}
        </Button>
      </div>
    </div>
  );
}
