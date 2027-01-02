import { Navigate, useParams } from 'react-router-dom';
import { Button, Spinner } from '@heroui/react';
import {
  BellIcon,
  FolderIcon,
  Gauge,
  ListChecks,
  Settings2Icon,
  StethoscopeIcon,
  WorkflowIcon,
  WrenchIcon,
} from 'lucide-react';
import {
  FailedSessionEndAction,
  ResourceType,
  UseGetOneResourceByIdKeyFn,
  useGetAllResourcesKey,
  useGetOneResourceById,
  useUpdateOneResource,
  Resource,
  SupervisionMode,
  UpdateResourceDto,
} from '@attraccess/react-query-client';
import { SettingsDirectory } from '../../../components/settingsDirectory';
import type { SettingsDirectoryGroup } from '../../../components/settingsDirectory';
import { SharedDataTab } from '../editModal/tabs/shared';
import { MachineTab } from '../editModal/tabs/machine';
import { DoorTab } from '../editModal/tabs/door';
import { HealthNotificationsTab } from '../editModal/tabs/healthNotifications';
import { isValidGracePeriod } from '../editModal/tabs/isValidGracePeriod';
import { RetrainingTab } from '../editModal/tabs/retraining';
import { SupervisionTab } from '../editModal/tabs/supervision';
import { ResourceReaderUiSettings } from '../../readerUi/ResourceReaderUiSettings';
import { ResourceMetadataEditor } from '../editModal/resourceMetadataEditor';
import { sessionDurationSettingsError } from '../editModal/tabs/sessionDurationSettingsError';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import { isFileRefused } from '../../../utils/apiError';
import editorEn from '../editModal/resourceEditModal.en.json';
import editorDe from '../editModal/resourceEditModal.de.json';
import en from './en.json';
import de from './de.json';
import { useResourcePluginSettingsGroups } from '../../plugins/useResourcePluginSettingsGroups';
import { useModuleLicense } from '../../../components/licenseRefusal/useModuleLicense';

export type FormData = Omit<UpdateResourceDto, 'metadata'> & { metadata: Record<string, unknown> };

export function fromResource(resource: Resource): FormData {
  return {
    name: resource.name,
    description: resource.description ?? '',
    allowTakeOver: resource.allowTakeOver ?? false,
    askMaintenanceCheckOnSessionEnd: resource.askMaintenanceCheckOnSessionEnd ?? true,
    failedSessionEndAction: resource.failedSessionEndAction ?? FailedSessionEndAction.REQUEST_MAINTENANCE,
    maxParallelSessions: resource.maxParallelSessions ?? 1,
    healthNotificationGracePeriodSeconds: resource.healthNotificationGracePeriodSeconds ?? 60,
    maxSessionDurationMinutes: resource.maxSessionDurationMinutes ?? null,
    requireSessionDurationEstimate: resource.requireSessionDurationEstimate ?? false,
    defaultSessionDurationEstimateMinutes: resource.defaultSessionDurationEstimateMinutes ?? null,
    type: resource.type ?? ResourceType.MACHINE,
    separateUnlockAndUnlatch: resource.separateUnlockAndUnlatch ?? false,
    accessOnly: resource.accessOnly ?? false,
    retrainingMaxAgeDays: resource.retrainingMaxAgeDays ?? null,
    retrainingMaxInactivityDays: resource.retrainingMaxInactivityDays ?? null,
    retrainingBlocksAccess: resource.retrainingBlocksAccess ?? false,
    supervisionMode: resource.supervisionMode ?? SupervisionMode.INTRODUCTION_REQUIRED,
    supervisedUsagesUntilIntroduction: resource.supervisedUsagesUntilIntroduction ?? null,
    autoIntroductionTarget: resource.autoIntroductionTarget ?? null,
    autoIntroductionGroupId: resource.autoIntroductionGroupId ?? null,
    metadata: (resource.metadata ?? {}) as Record<string, unknown>,
  };
}

export function ResourceSettingsPage() {
  const { id } = useParams<{ id: string }>();
  const resourceId = Number(id);
  if (!Number.isInteger(resourceId) || resourceId <= 0) return <Navigate to="/resources" replace />;
  return <ResourceSettingsEditor resourceId={resourceId} />;
}

function ResourceSettingsEditor({ resourceId }: { resourceId: number }) {
  const hasReaders = useModuleLicense('attractap').status === 'licensed';
  const { t } = useTranslations({ en: { ...editorEn, ...en }, de: { ...editorDe, ...de } });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const pluginGroups = useResourcePluginSettingsGroups(resourceId);
  const { data: resource, isLoading, error } = useGetOneResourceById({ path: { id: resourceId } });
  const [formData, setFormData] = useState<FormData | null>(null);
  const [selectedImage, setSelectedImage] = useState<File | null>();
  const [deleteImage, setDeleteImage] = useState(false);
  const [dirty, setDirty] = useState(false);
  const editRevision = useRef(0);
  const submittedRevision = useRef(0);

  useEffect(() => {
    if (resource && !dirty) setFormData(fromResource(resource));
  }, [resource, dirty]);

  const setField = useCallback(<T extends keyof FormData>(field: T, value: FormData[T]) => {
    editRevision.current += 1;
    setFormData((previous) => previous && { ...previous, [field]: value });
    setDirty(true);
  }, []);

  const updateResource = useUpdateOneResource(undefined, {
    onSuccess: (updated) => {
      toast.success({
        title: t('update.success.toast.title'),
        description: t('update.success.toast.description', { name: updated.name }),
      });
      queryClient.setQueryData(UseGetOneResourceByIdKeyFn({ path: { id: resourceId } }), updated);
      queryClient.invalidateQueries({ queryKey: [useGetAllResourcesKey] });
      queryClient.invalidateQueries({ queryKey: UseGetOneResourceByIdKeyFn({ path: { id: resourceId } }) });
      if (editRevision.current === submittedRevision.current) {
        setFormData(fromResource(updated));
        setSelectedImage(undefined);
        setDeleteImage(false);
        setDirty(false);
      }
    },
    onError: (updateError) =>
      toast.error({
        title: t('update.error.toast.title'),
        description: isFileRefused(updateError)
          ? t('update.error.toast.imageRefused')
          : `${t('update.error.toast.description')} ${(updateError as Error).message}`,
      }),
  });

  const save = () => {
    if (updateResource.isPending) return;
    if (!formData || !formData.name?.trim()) {
      toast.error({ title: t('inputs.name.required') });
      return;
    }
    if (!isValidGracePeriod(formData.healthNotificationGracePeriodSeconds ?? 60)) {
      toast.error({ title: t('inputs.healthNotifications.gracePeriod.invalid') });
      return;
    }
    const durationError = sessionDurationSettingsError(formData);
    if (durationError) {
      toast.error({ title: t(durationError) });
      return;
    }
    submittedRevision.current = editRevision.current;
    updateResource.mutate({
      path: { id: resourceId },
      body: {
        ...formData,
        name: formData.name.trim(),
        // Only doors can be access only; a door switched to a machine drops it.
        accessOnly: formData.type === ResourceType.DOOR && Boolean(formData.accessOnly),
        image: selectedImage ?? undefined,
        deleteImage,
      },
    });
  };

  if (isLoading || (!resource && !error))
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  if (error || !resource || !formData) return <div className="py-16 text-center">{t('notFound')}</div>;

  const saveButton = (
    <div className="mt-5 flex justify-end">
      <Button
        variant="primary"
        onPress={save}
        isPending={updateResource.isPending}
        isDisabled={!dirty}
        data-cy="resource-settings-save"
      >
        {t('save')}
      </Button>
    </div>
  );
  const editorProps = { formData, setField, resource };
  const groups: SettingsDirectoryGroup[] = [
    {
      key: 'general',
      label: t('groups.general'),
      items: [
        {
          key: 'details',
          title: t('topics.details.title'),
          description: t('topics.details.description'),
          icon: <Gauge size={19} />,
          content: (
            <>
              <SharedDataTab
                {...editorProps}
                onImageSelected={(file) => {
                  editRevision.current += 1;
                  setSelectedImage(file);
                  setDeleteImage(file === null);
                  setDirty(true);
                }}
              />
              {saveButton}
            </>
          ),
        },
        {
          key: 'behavior',
          title: t('topics.behavior.title'),
          description: t('topics.behavior.description'),
          icon: <WrenchIcon size={19} />,
          content: (
            <>
              <div className="flex flex-col gap-5">
                <div className="flex gap-2">
                  {[ResourceType.MACHINE, ResourceType.DOOR].map((type) => (
                    <Button
                      key={type}
                      variant={formData.type === type ? 'primary' : 'outline'}
                      onPress={() => setField('type', type)}
                    >
                      {t(`inputs.type.options.${type}`)}
                    </Button>
                  ))}
                </div>
                {formData.type === ResourceType.DOOR ? <DoorTab {...editorProps} /> : <MachineTab {...editorProps} />}
              </div>
              {saveButton}
            </>
          ),
        },
        {
          key: 'metadata',
          title: t('topics.metadata.title'),
          description: t('topics.metadata.description'),
          icon: <Settings2Icon size={19} />,
          content: (
            <>
              <ResourceMetadataEditor value={formData.metadata} onChange={(value) => setField('metadata', value)} />
              {saveButton}
            </>
          ),
        },
      ],
    },
    {
      key: 'access',
      label: t('groups.access'),
      items: [
        {
          key: 'retraining',
          title: t('topics.retraining.title'),
          description: t('topics.retraining.description'),
          content: (
            <>
              <RetrainingTab {...editorProps} />
              {saveButton}
            </>
          ),
        },
        {
          key: 'supervision',
          title: t('topics.supervision.title'),
          description: t('topics.supervision.description'),
          content: (
            <>
              <SupervisionTab {...editorProps} />
              {saveButton}
            </>
          ),
        },
        ...(hasReaders
          ? [
              {
                key: 'readerUi',
                title: t('topics.readerUi.title'),
                description: t('topics.readerUi.description'),
                content: <ResourceReaderUiSettings resourceId={resourceId} />,
              },
            ]
          : []),
        {
          key: 'groups',
          title: t('topics.groups.title'),
          description: t('topics.groups.description'),
          icon: <FolderIcon size={19} />,
          to: `/resources/${resourceId}/groups`,
        },
        {
          key: 'forms',
          title: t('topics.forms.title'),
          description: t('topics.forms.description'),
          icon: <ListChecks size={19} />,
          to: `/resources/${resourceId}/forms`,
        },
      ],
    },
    {
      key: 'automation',
      label: t('groups.automation'),
      items: [
        {
          key: 'flows',
          title: t('topics.flows.title'),
          description: t('topics.flows.description'),
          icon: <WorkflowIcon size={19} />,
          to: `/resources/${resourceId}/flows`,
        },
        {
          key: 'healthNotifications',
          title: t('topics.healthNotifications.title'),
          description: t('topics.healthNotifications.description'),
          searchTerms: [t('inputs.healthNotifications.gracePeriod.label')],
          icon: <BellIcon size={19} />,
          content: (
            <>
              <HealthNotificationsTab {...editorProps} />
              {saveButton}
            </>
          ),
        },
        {
          key: 'diagnostics',
          title: t('topics.diagnostics.title'),
          description: t('topics.diagnostics.description'),
          icon: <StethoscopeIcon size={19} />,
          to: `/resources/${resourceId}/diagnostics`,
        },
      ],
    },
  ];

  return (
    <div data-cy="resource-settings-page">
      <PageHeader
        title={t('title', { name: resource.name })}
        subtitle={t('subtitle')}
        icon={<Settings2Icon size={20} />}
        backTo={`/resources/${resourceId}`}
      />
      <SettingsDirectory
        groups={[...groups, ...pluginGroups]}
        searchLabel={t('search')}
        emptyMessage={t('noResults')}
      />
    </div>
  );
}
