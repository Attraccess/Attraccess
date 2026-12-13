import { MeterSelector } from '../../../meters/MeterSelector';
import { Button, DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, Form, useOverlayState } from '@heroui/react';
import { Property, PropertyInput } from './property-input/index';
import { dropWithdrawnChoices, isValueValid, initializeValue } from './property-input/schema-values';
import { ResourceFlowNodeSchemaDto, ResourceFlowNodeType } from '@attraccess/react-query-client';
import { LinkOutEditor } from './link-out/LinkOutEditor';
import { linkOutIncomplete, type LinkOutData } from './link-out/linkReceivers';
import { useResolveFlowNodeSchema } from '../../flowOwner';
import { useNodeId, useNodesData } from '@xyflow/react';
import { useFlowContext } from '../../context/flowContext';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StandardDrawer, TExists, TFunction } from '@attraccess/plugins-frontend-ui';

export const configProperty = (schema: ResourceFlowNodeSchemaDto) => {
  const configSchema = { ...schema.configSchema };
  delete configSchema.preview;
  return { ...configSchema, type: 'object' } as Property<unknown>;
};

/** Dropping a choice can withdraw the ones below it, level by level; the bound only stops a schema that never settles. */
const MAX_SCHEMA_PASSES = 5;

export interface Props {
  schema: ResourceFlowNodeSchemaDto;
  children: (onOpen: () => void) => React.ReactNode;
  tNodeTranslations: TFunction;
  tNodeExists?: TExists;
}

export function NodeEditor(props: Props) {
  const { tNodeTranslations: t, tNodeExists, schema } = props;
  const { isOpen, open, setOpen, close } = useOverlayState();

  const nodeId = useNodeId();
  const currentData = useNodesData(nodeId as string);
  const { updateNodeData, owner, resourceId } = useFlowContext();
  const formRef = useRef<HTMLFormElement>(null);

  const [data, setData] = useState<Record<string, unknown>>(currentData?.data ?? {});
  const [resolvedSchema, setResolvedSchema] = useState(schema);
  const [hasSchemaError, setHasSchemaError] = useState(false);
  const [isResolvingSchema, setIsResolvingSchema] = useState(false);
  const resolveNodeSchema = useResolveFlowNodeSchema(owner);
  const schemaRequest = useRef(0);
  const schemaResolutionTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dataRef = useRef(data);
  const offeredRef = useRef<Record<string, Property<unknown>>>({});

  const canSave = useRef(false);
  const invalidateRequest = useCallback(() => {
    canSave.current = false;
    schemaRequest.current += 1;
    clearTimeout(schemaResolutionTimeout.current);
    schemaResolutionTimeout.current = undefined;
  }, []);
  const onClose = useCallback(() => {
    invalidateRequest();
    close();
  }, [close, invalidateRequest]);

  const onSave = useCallback(() => {
    if (!canSave.current || !isValueValid(configProperty(resolvedSchema), dataRef.current, true) || !formRef.current) {
      return;
    }
    if (!formRef.current.checkValidity()) {
      return;
    }
    updateNodeData(nodeId as string, dataRef.current);
    onClose();
  }, [nodeId, resolvedSchema, updateNodeData, onClose]);

  const onFormSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      onSave();
    },
    [onSave],
  );

  const resolveSchema = useCallback(
    async (config: Record<string, unknown>) => {
      canSave.current = false;
      const request = ++schemaRequest.current;
      setIsResolvingSchema(true);
      setHasSchemaError(false);

      try {
        for (let pass = 1, nextConfig = config; pass <= MAX_SCHEMA_PASSES; pass += 1) {
          const nextSchema = await resolveNodeSchema(schema.type, nextConfig);
          if (request !== schemaRequest.current) return;

          setResolvedSchema(nextSchema);
          const properties = configProperty(nextSchema).properties ?? {};
          const retainedData = Object.fromEntries(
            Object.entries(dataRef.current).filter(([name]) => Object.hasOwn(properties, name)),
          );
          const offered = dropWithdrawnChoices(offeredRef.current, properties, retainedData);
          const nextData = initializeValue(configProperty(nextSchema), offered.data, true) as Record<string, unknown>;
          offeredRef.current = properties;
          dataRef.current = nextData;
          setData(nextData);
          if (!offered.refresh) break;
          nextConfig = nextData;
        }
        canSave.current = true;
      } catch {
        if (request === schemaRequest.current) {
          setHasSchemaError(true);
        }
      } finally {
        if (request === schemaRequest.current) setIsResolvingSchema(false);
      }
    },
    [resolveNodeSchema, schema.type],
  );

  const scheduleSchemaResolution = useCallback(
    (config: Record<string, unknown>) => {
      invalidateRequest();
      setIsResolvingSchema(true);
      setHasSchemaError(false);
      schemaResolutionTimeout.current = setTimeout(() => {
        schemaResolutionTimeout.current = undefined;
        void resolveSchema(config);
      }, 300);
    },
    [resolveSchema, invalidateRequest],
  );

  useEffect(() => {
    invalidateRequest();
    if (isOpen) {
      const initial = initializeValue(configProperty(schema), currentData?.data ?? {}, true) as Record<string, unknown>;
      dataRef.current = initial;
      offeredRef.current = {};
      setData(initial);
      setResolvedSchema(schema);
      setHasSchemaError(false);
      setIsResolvingSchema(schema.configSchema.dynamic === true);
      if (schema.configSchema.dynamic === true) void resolveSchema(initial);
      else canSave.current = true;
    }
    return invalidateRequest;
  }, [isOpen, resolveSchema, schema, currentData, invalidateRequest]);

  const onInputChange = useCallback(
    (propertyName: string, value: unknown, refreshesSchema?: boolean) => {
      const next = { ...dataRef.current, [propertyName]: value };
      dataRef.current = next;
      setData(next);
      if (schema.configSchema.dynamic === true && refreshesSchema) {
        scheduleSchemaResolution(next);
      }
    },
    [schema.configSchema.dynamic, scheduleSchemaResolution],
  );

  const isLinkOut = resolvedSchema.type === ResourceFlowNodeType.LINK_OUT;
  const onLinkOutChange = useCallback((next: LinkOutData) => {
    dataRef.current = { ...dataRef.current, ...next };
    setData(dataRef.current);
  }, []);

  const titleKey = 'nodes.' + resolvedSchema.type + '.title';
  const descriptionKey = 'nodes.' + resolvedSchema.type + '.description';
  const nodeTitle = tNodeExists?.(titleKey) ? t(titleKey) : (resolvedSchema.label ?? resolvedSchema.type);
  const nodeDescription = tNodeExists?.(descriptionKey) ? t(descriptionKey) : (resolvedSchema.description ?? '');

  return (
    <>
      {props.children(open)}
      <StandardDrawer
        dialogProps={{ 'aria-label': nodeTitle }}
        isOpen={isOpen}
        onOpenChange={(nextOpen) => (nextOpen ? setOpen(true) : onClose())}
      >
        <DrawerHeader className="flex flex-col gap-1">
          <DrawerHeading className="text-lg font-semibold">{nodeTitle}</DrawerHeading>
          <p className="text-sm text-default-500">{nodeDescription}</p>
        </DrawerHeader>

        <DrawerBody className="flex flex-col gap-2">
          <Form onSubmit={onFormSubmit} ref={formRef} className="flex flex-col gap-4">
            {hasSchemaError ? (
              <p role="alert" className="text-sm text-danger">
                {t('nodes.genericConfig.refreshFailed')}
              </p>
            ) : null}
            {hasSchemaError ? (
              <Button type="button" variant="secondary" onPress={() => void resolveSchema(dataRef.current)}>
                {t('nodes.genericConfig.retry')}
              </Button>
            ) : null}
            {isResolvingSchema ? (
              <p role="status" className="text-sm text-default-500">
                {t('nodes.genericConfig.refreshing')}
              </p>
            ) : null}
            {resourceId !== undefined && resolvedSchema.type.includes('.resource.metering.') && (
              <MeterSelector
                resourceId={resourceId}
                value={typeof data.meterId === 'number' ? data.meterId : undefined}
                onChange={(id) => {
                  onInputChange('meterId', id);
                }}
              />
            )}
            {isLinkOut && (
              <LinkOutEditor tNodeTranslations={t} value={data as LinkOutData} onChange={onLinkOutChange} />
            )}
            {Object.entries(
              (isLinkOut ? {} : (resolvedSchema.configSchema.properties ?? {})) as Record<string, Property<unknown>>,
            )
              .filter(([name]) => !resolvedSchema.type.includes('.resource.metering.') || name !== 'meterId')
              .map(([propertyName, property]) => (
                <PropertyInput
                  key={propertyName}
                  isRequired={(resolvedSchema.configSchema.required as string[])?.includes(propertyName)}
                  nodeType={resolvedSchema.type}
                  tNodeTranslations={t}
                  tNodeExists={tNodeExists}
                  name={propertyName}
                  schema={property}
                  value={data[propertyName]}
                  onChange={(value, refreshesSchema) => onInputChange(propertyName, value, refreshesSchema)}
                />
              ))}
            <input hidden type="submit" />
          </Form>
        </DrawerBody>

        <DrawerFooter className="flex flex-wrap gap-2 justify-end">
          <Button variant="ghost" onPress={onClose}>
            {t('editor.buttons.cancel')}
          </Button>
          <Button
            variant="primary"
            onPress={onSave}
            isDisabled={
              isResolvingSchema ||
              hasSchemaError ||
              !isValueValid(configProperty(resolvedSchema), data, true) ||
              (isLinkOut && linkOutIncomplete(data as LinkOutData))
            }
          >
            {t('editor.buttons.save')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
    </>
  );
}
