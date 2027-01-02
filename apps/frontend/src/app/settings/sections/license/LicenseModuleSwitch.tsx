import { useQueryClient } from '@tanstack/react-query';
import { ConfirmableButton, ConfirmableHost, LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError, UseListLicenseModulesKeyFn, useSetLicenseModuleEnabled } from '@attraccess/react-query-client';
import { useModuleName } from '../../../../components/licenseRefusal/useModuleName';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { usePluginModuleRestart } from './usePluginModuleRestart';
import en from './en.json';
import de from './de.json';

interface Props {
  module: string;
  isEnabled: boolean;
  /** Switching the module loads or unloads a plugin, which restarts the server. */
  restartsServer: boolean;
}

/**
 * The switch of one licensed module, saved at once. It shows the stored value: switching off asks first, as does
 * switching on a module that makes the server restart.
 */
export function LicenseModuleSwitch({ module, isEnabled, restartsServer }: Readonly<Props>) {
  const { t, tExists } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const moduleName = useModuleName();
  const name = moduleName(module);
  const reloadAfterRestart = usePluginModuleRestart(restartsServer);
  const { mutateAsync, isPending } = useSetLicenseModuleEnabled();

  const description = `moduleTexts.${module}.description`;
  // Modules without a text of their own are those of plugins.
  const ownOffText = `moduleTexts.${module}.off`;
  const pluginOffText = restartsServer ? 'modules.restartOnDisable' : 'modules.noRestartOnDisable';

  const save = async (enabled: boolean) => {
    const reload = await reloadAfterRestart();
    const restartText = reload ? 'modules.restartingDescription' : 'modules.restartingReloadYourself';
    try {
      const modules = await mutateAsync({ path: { module }, body: { enabled } });
      queryClient.setQueryData(UseListLicenseModulesKeyFn(), modules);
      toast.success({
        title: t(enabled ? 'modules.switchedOn' : 'modules.switchedOff', { module: name }),
        description: restartsServer ? t(restartText) : undefined,
      });
      // The module is part of nearly every page: let all of them follow.
      void queryClient.invalidateQueries();
      reload?.(() =>
        toast.error({ title: t('modules.restartFailed'), description: t('modules.restartFailedDescription') }),
      );
    } catch (error) {
      toast.error({ title: t('modules.saveFailed'), description: getApiErrorMessage(error as ApiError) });
      void queryClient.invalidateQueries({ queryKey: UseListLicenseModulesKeyFn() });
      throw error;
    }
  };

  // Read-only rather than disabled while saving: a disabled switch loses the keyboard focus.
  const renderSwitch = (onChange: () => void) => (
    <LabeledSwitch
      isSelected={isEnabled}
      isReadOnly={isPending}
      onChange={onChange}
      data-cy={`license-module-${module}`}
    >
      <span className="flex min-w-0 flex-col text-start">
        <span className="text-sm font-medium text-foreground">{name}</span>
        <span className="text-xs text-muted">
          {t(tExists(description) ? description : 'moduleTexts.plugin.description')}
        </span>
      </span>
    </LabeledSwitch>
  );

  const needsConfirm = isEnabled || restartsServer;
  const action = isEnabled ? 'off' : 'on';
  const offText = tExists(ownOffText) ? ownOffText : pluginOffText;
  const message = t(isEnabled ? offText : 'modules.restartOnEnable');

  // One tree for both values: a remounted switch would lose the keyboard focus. The host keeps the dialog's texts as
  // they were when it opened, also once the switch has its new value.
  return (
    <ConfirmableHost>
      <ConfirmableButton
        status="warning"
        label={t(`modules.confirm.${action}`)}
        onConfirm={() => save(!isEnabled)}
        confirm={{
          title: t(`modules.confirm.${action}Title`, { module: name }),
          message,
          confirmDataCy: 'license-module-confirm',
        }}
        renderActivator={(open) => renderSwitch(() => (needsConfirm ? open() : void save(true).catch(() => undefined)))}
      />
    </ConfirmableHost>
  );
}
