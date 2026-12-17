import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AlertContent, AlertDescription, Button, Checkbox, Description, Spinner } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { nanoid } from 'nanoid';
import { fromGraph, toGraph, type SimpleFlowConfig, type SimpleFlowDevice } from '@attraccess/application-models';
import type { ResourceFlowSaveDto } from '@attraccess/react-query-client';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { FlowUnsavedChangesGuard } from '../FlowUnsavedChangesGuard';
import { useFlowCanvasQuery, useSaveFlowCanvas, type FlowOwner } from '../flowOwner';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import de from './de.json';
import en from './en.json';
import type { EditorBridge } from './editorBridge';
import { SimpleFlowDeviceCard } from './SimpleFlowDeviceCard';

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
const keyOf = (devices: SimpleFlowDevice[], healthMonitoring: boolean) => JSON.stringify({ devices, healthMonitoring });

interface Props {
  owner: FlowOwner;
  bridge: EditorBridge;
  /** The stored graph does not fit the wizard (any more): the page opens the canvas. */
  onNotFitting: () => void;
}

/** Simple mode: which devices a resource switches when a usage starts and ends, and whether it watches their health. */
export function SimpleFlowWizard({ owner, bridge, onNotFitting }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const { data: canvas, isError } = useFlowCanvasQuery(owner);
  const { saveAsync, isPending } = useSaveFlowCanvas(owner, {
    onError: (error) => toast.apiError({ error, t, tExists, baseTranslationKey: 'api' }),
  });
  const reading = useMemo(() => (canvas ? fromGraph(canvas) : null), [canvas]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [healthMonitoring, setHealthMonitoring] = useState(false);

  const filled = useRef(false);
  useEffect(() => {
    if (!reading) return;
    if (reading.removed.length > 0) {
      onNotFitting();
      return;
    }
    // The wizard starts from what is saved; later saves leave the form as it is.
    if (filled.current) return;
    filled.current = true;
    setRows(reading.config.devices.length > 0 ? reading.config.devices.map((device) => newRow(device)) : [newRow()]);
    setHealthMonitoring(reading.config.healthMonitoring);
  }, [reading, onNotFitting]);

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
      {(canvas?.validationErrors ?? []).length > 0 && (
        <Alert status="warning" data-cy="simple-flow-validation">
          <AlertStatusIcon status="warning" />
          <AlertContent>
            <AlertDescription>
              <p>{t('validation')}</p>
              <ul className="list-disc pl-5">
                {canvas?.validationErrors?.map((error) => (
                  <li key={`${error.nodeId}-${error.field}`}>{error.message}</li>
                ))}
              </ul>
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {rows.map((row) => (
        <SimpleFlowDeviceCard
          key={row.rowId}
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
