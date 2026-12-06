import { AlertStatusIcon, Button, LabeledSwitch, StandardModal } from '@attraccess/plugins-frontend-ui';
import {
  type PluginDataSummaryDto,
  type PluginRemovalResultDto,
  useDeletePlugin,
  useGetPluginData,
  useGetPlugins,
  usePluginControllerRemovalPlan,
  usePluginControllerRemovePackageGraph,
} from '@attraccess/react-query-client';
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
} from '@heroui/react';
import { useState } from 'react';
import { useToastMessage } from '../../../../../components/toastProvider';
import { reloadPage } from '../../../../../utils/reloadPage';
import { ProtectedDataConfirmation } from '../pluginData/ProtectedDataConfirmation';
import { isProtectedDataConfirmed } from '../pluginData/isProtectedDataConfirmed';
import { usePluginDataSummaryText } from '../pluginData/usePluginDataSummaryText';
import { dependencyError } from '../dependencies/dependencyError';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { rememberPluginRemoval } from './removalNotice';
import { useInstalledNpmPlugins } from './useInstalledNpmPlugins';

interface Props {
  /** The id of the plugin to remove; the dialog is open while this is set. */
  pluginId: string | null;
  onClose: () => void;
}

/**
 * Removes a plugin, whichever way it was installed. Its data is kept by default; the administrator may delete it
 * permanently with the same switch for every install type (and for every plugin an npm removal takes with it).
 * Protected data needs the plugin name typed before Remove is enabled.
 */
export function RemovePluginModal({ pluginId, onClose }: Props) {
  const { t } = usePluginsTranslations();
  const toast = useToastMessage();
  const describeData = usePluginDataSummaryText();
  const { data: plugins } = useGetPlugins();
  const { installedByDirectory } = useInstalledNpmPlugins();
  const [approvedRemovalPlan, setApprovedRemovalPlan] = useState<string | null>(null);
  const [removeFailure, setRemoveFailure] = useState<string | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const [confirmations, setConfirmations] = useState<Record<string, string>>({});

  const dismiss = () => {
    setApprovedRemovalPlan(null);
    setRemoveFailure(null);
    setDeleteData(false);
    setConfirmations({});
    onClose();
  };

  // The server drops the plugin's bundle from the served asset set, so the running frontend is holding modules that
  // no longer exist: one page reload (not a server restart) gets back to a consistent app, and the restart banner and
  // the toasts (see rememberPluginRemoval) show after it.
  const removed = (result: PluginRemovalResultDto | undefined) => {
    dismiss();
    rememberPluginRemoval(result?.dataDeletionIncomplete ?? []);
    reloadPage();
  };

  const { mutate: deletePlugin, isPending: isDeleting } = useDeletePlugin(undefined, {
    onSuccess: (result) => removed(result as PluginRemovalResultDto | undefined),
    onError: () => {
      toast.error({ title: t('error.delete.title'), description: t('error.delete.description') });
    },
  });
  const { mutateAsync: removePackageGraph, isPending: isRemovingGraph } = usePluginControllerRemovePackageGraph();

  const deletingPlugin = plugins?.find((plugin) => plugin.id === pluginId);
  const npmPackage = deletingPlugin ? installedByDirectory.get(deletingPlugin.pluginDirectory) : undefined;
  const deletingNpm = Boolean(npmPackage);
  // npm removals go by package name, which may differ from the plugin name (@attraccess/plugin-matter: matter).
  const packageName = npmPackage?.name ?? deletingPlugin?.name ?? '';
  const {
    data: removalPlan,
    error: removalPlanError,
    isFetching: isResolvingRemoval,
  } = usePluginControllerRemovalPlan({ path: { packageName } }, undefined, {
    enabled: deletingNpm,
    staleTime: 0,
    retry: false,
  });
  const { data: uploadedData, isFetching: isResolvingData } = useGetPluginData(
    { path: { pluginId: pluginId ?? '' } },
    undefined,
    { enabled: Boolean(deletingPlugin) && !deletingNpm, staleTime: 0, retry: false },
  );
  const dependantsToRemove = removalPlan?.filter((plugin) => plugin.name !== packageName) ?? [];
  const removalApprovalToken = JSON.stringify(removalPlan?.map(({ name, version }) => ({ name, version })));
  const removeDependantsApproved = Boolean(removalApprovalToken && approvedRemovalPlan === removalApprovalToken);

  // The data of every plugin this removal takes: the closure of an npm removal, or the one plugin.
  const removedData: PluginDataSummaryDto[] = deletingNpm
    ? (removalPlan ?? []).flatMap((plugin) => (plugin.data ? [plugin.data] : []))
    : uploadedData
      ? [uploadedData]
      : [];
  const withData = removedData.filter((data) => data.hasData);
  const unknownStorage = removedData.find((data) => data.storageUnknown);
  const showDataChoice = withData.length > 0 || Boolean(unknownStorage);
  const together = removedData.length > 1;
  const protectedData = deleteData ? withData.filter((data) => data.protected) : [];
  const confirmed = isProtectedDataConfirmed(protectedData, confirmations);

  const deleteConfirmedPlugin = async () => {
    if (!pluginId || !deletingPlugin) return;
    const confirmationsSent = protectedData.flatMap((data) => (data.pluginName ? [data.pluginName] : []));
    if (!deletingNpm) {
      deletePlugin({
        path: { pluginId },
        ...(deleteData
          ? { query: { deleteData: true, ...(confirmationsSent[0] ? { confirmation: confirmationsSent[0] } : {}) } }
          : {}),
      });
      return;
    }
    try {
      const result = await removePackageGraph({
        path: { packageName },
        body: {
          approvedDependants: dependantsToRemove.map(({ name }) => name),
          ...(deleteData ? { deleteData: true, confirmations: confirmationsSent } : {}),
        },
      });
      removed(result as PluginRemovalResultDto | undefined);
    } catch (error) {
      setRemoveFailure(dependencyError(error));
    }
  };

  return (
    <StandardModal
      isOpen={pluginId !== null}
      onOpenChange={(open) => !open && dismiss()}
      data-cy="plugins-list-delete-confirmation-modal"
      size="sm"
    >
      {({ close }) => (
        <>
          <ModalHeader>
            <ModalHeading>{t('deleteConfirmation.title')}</ModalHeading>
          </ModalHeader>
          <ModalBody className="flex flex-col gap-3">
            <p data-cy="plugins-list-delete-confirmation-message">
              {/* A refused plugin's code never ran, so there is nothing that runs on until the restart. */}
              {t(deletingPlugin?.refused ? 'deleteConfirmation.messageRefused' : 'deleteConfirmation.message', {
                pluginName: deletingPlugin?.name ?? '',
              })}
              {showDataChoice && !deleteData ? (
                <> {t(together ? 'deleteConfirmation.dataKeptTogether' : 'deleteConfirmation.dataKept')}</>
              ) : null}
            </p>
            {deletingNpm && isResolvingRemoval ? <p role="status">{t('dependencies.loading')}</p> : null}
            {!deletingNpm && isResolvingData ? <p role="status">{t('deleteConfirmation.loadingData')}</p> : null}
            {dependantsToRemove.length ? (
              <Alert status="warning">
                <AlertStatusIcon status="warning" />
                <AlertContent>
                  <AlertTitle>{t('dependencies.requiredBy')}</AlertTitle>
                  <AlertDescription>{t('dependencies.removalDescription')}</AlertDescription>
                  <ul>
                    {dependantsToRemove.map((plugin) => (
                      <li key={plugin.name} className="break-words">
                        {plugin.name} · {plugin.version}
                      </li>
                    ))}
                  </ul>
                  <LabeledSwitch
                    isSelected={removeDependantsApproved}
                    onChange={(approved) => setApprovedRemovalPlan(approved ? removalApprovalToken : null)}
                  >
                    {t('dependencies.removeTogether')}
                  </LabeledSwitch>
                </AlertContent>
              </Alert>
            ) : null}
            {showDataChoice ? (
              <LabeledSwitch
                isSelected={deleteData}
                isDisabled={Boolean(unknownStorage)}
                onChange={setDeleteData}
                data-cy="plugins-list-delete-data-switch"
              >
                {t(together ? 'deleteConfirmation.deleteDataTogether' : 'deleteConfirmation.deleteData')}
              </LabeledSwitch>
            ) : null}
            {unknownStorage ? (
              <p className="text-sm text-muted" data-cy="plugins-list-delete-data-unavailable">
                {t('deleteConfirmation.deleteDataUnavailable', { pluginName: unknownStorage.pluginName ?? '' })}
              </p>
            ) : null}
            {deleteData ? (
              <Alert status="danger" data-cy="plugins-list-delete-data-warning">
                <AlertStatusIcon status="danger" />
                <AlertContent>
                  <AlertTitle>{t('deleteConfirmation.deleteDataWarning')}</AlertTitle>
                  <ul>
                    {withData.map((data) => (
                      <li key={data.pluginId} className="break-words">
                        {data.pluginName} · {describeData(data)}
                      </li>
                    ))}
                  </ul>
                </AlertContent>
              </Alert>
            ) : null}
            {protectedData.map((data) => (
              <ProtectedDataConfirmation
                key={data.pluginId}
                data={data}
                value={confirmations[data.pluginName ?? ''] ?? ''}
                onChange={(value) => setConfirmations((current) => ({ ...current, [data.pluginName ?? '']: value }))}
              />
            ))}
            {removalPlanError || removeFailure ? (
              <p role="alert" className="text-danger">
                {removeFailure ?? dependencyError(removalPlanError)}
              </p>
            ) : null}
          </ModalBody>
          <ModalFooter>
            <Button
              variant="ghost"
              onPress={close}
              isDisabled={isDeleting || isRemovingGraph}
              data-cy="plugins-list-delete-confirmation-cancel-button"
            >
              {t('deleteConfirmation.cancel')}
            </Button>
            <Button
              variant="danger"
              onPress={() => void deleteConfirmedPlugin()}
              isPending={isDeleting || isRemovingGraph}
              isDisabled={
                !confirmed ||
                (!deletingNpm && isResolvingData) ||
                (deletingNpm &&
                  (isResolvingRemoval ||
                    !removalPlan ||
                    Boolean(removalPlanError) ||
                    (dependantsToRemove.length > 0 && !removeDependantsApproved)))
              }
              data-cy="plugins-list-delete-confirmation-delete-button"
            >
              {t('deleteConfirmation.delete')}
            </Button>
          </ModalFooter>
        </>
      )}
    </StandardModal>
  );
}
