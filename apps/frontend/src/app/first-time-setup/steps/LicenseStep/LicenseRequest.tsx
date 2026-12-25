import { Spinner } from '@heroui/react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  type FirstTimeSetupStatusDto,
  type LicenseServerSetupStatusDto,
  useCheckFirstTimeSetupLicense,
  useGetFirstTimeSetupLicenseServer,
  UseGetFirstTimeSetupLicenseServerKeyFn,
  UseGetFirstTimeSetupStatusKeyFn,
} from '@attraccess/react-query-client';
import { CopyInstanceIdButton } from '../../../../components/licenseRequest/CopyInstanceIdButton';
import { LicenseRequestMailLink } from '../../../../components/licenseRequest/LicenseRequestMailLink';
import { LICENSE_CONTACT_EMAIL } from '../../../../components/licenseRequest/licenseRequestMailto';
import { useToastMessage } from '../../../../components/toastProvider';
import en from './en.json';
import de from './de.json';

const STATUS_POLL_MS = 5_000;

type RequestState = 'loading' | 'loadFailed' | 'off' | 'unreachable' | 'connecting' | 'waiting';

function requestState(status: LicenseServerSetupStatusDto | undefined, hasFailed: boolean): RequestState {
  if (!status) return hasFailed ? 'loadFailed' : 'loading';
  if (!status.enabled) return 'off';
  if (status.connection === 'unreachable') return 'unreachable';
  return status.instanceId ? 'waiting' : 'connecting';
}

interface LicenseRequestProps {
  /** Asks for the connection only while the step is open. */
  isActive: boolean;
  /** The stored Application URL, for the email. */
  url?: string | null;
  onEnterKey: () => void;
  onSkip: () => void;
  onBack: () => void;
}

/** No key yet: how to request a license, and whether it can arrive by itself. The wizard notices when it did. */
export function LicenseRequest({ isActive, url, onEnterKey, onSkip, onBack }: Readonly<LicenseRequestProps>) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { data: status, isFetchedAfterMount } = useGetFirstTimeSetupLicenseServer({}, undefined, {
    enabled: isActive,
    refetchInterval: STATUS_POLL_MS,
  });
  const { mutate: checkAgain, isPending: isChecking } = useCheckFirstTimeSetupLicense(undefined, {
    async onSuccess(next) {
      queryClient.setQueryData(UseGetFirstTimeSetupLicenseServerKeyFn(), next);
      await queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
      const setup = queryClient.getQueryData<FirstTimeSetupStatusDto>(UseGetFirstTimeSetupStatusKeyFn());
      // With a license the step says so itself.
      if (setup?.stepsCompleted.license) return;
      if (next.connection === 'unreachable') toast.warning({ title: t('request.unreachable.title') });
      else toast.info({ title: t('request.notYet.title'), description: t('request.notYet.description') });
    },
    onError() {
      // Attraccess did not answer, for example because the license it just fetched restarts it.
      queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
      toast.error({ title: t('request.loadFailed.title'), description: t('request.loadFailed.description') });
    },
  });

  // Not `isError`: every new try resets it as long as there is no answer.
  const state = requestState(status, isFetchedAfterMount);
  const instanceId = status?.instanceId;
  const needsKey = state === 'off' || state === 'unreachable';
  const email = LICENSE_CONTACT_EMAIL;

  return (
    <>
      <h3 className="font-semibold">{t('request.title')}</h3>
      <div role="status">
        {state === 'loading' && (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Spinner size="sm" />
            {t('request.loading')}
          </div>
        )}
        {(needsKey || state === 'loadFailed') && (
          <StatusAlert status="warning" title={t(`request.${state}.title`)}>
            {t(`request.${state}.description`, { email })}
          </StatusAlert>
        )}
        {(state === 'waiting' || state === 'connecting') && <p>{t('request.intro', { email })}</p>}
      </div>
      {instanceId && (
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted">{t('request.instanceId')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 break-all text-sm" data-cy="setup-instance-id">
              {instanceId}
            </code>
            <CopyInstanceIdButton instanceId={instanceId} />
          </div>
        </div>
      )}
      {(state === 'waiting' || state === 'connecting') && (
        <div className="flex items-center gap-2 text-sm text-muted" role="status">
          <Spinner size="sm" aria-hidden />
          {t(`request.${state}`)}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(needsKey || state === 'waiting') && <LicenseRequestMailLink instanceId={instanceId} url={url} />}
        {(state === 'waiting' || state === 'unreachable') && (
          <Button variant="secondary" isPending={isChecking} onPress={() => checkAgain({})}>
            {t('request.checkAgain')}
          </Button>
        )}
        {(needsKey || state === 'loadFailed') && (
          <Button variant="secondary" onPress={onEnterKey}>
            {t('request.enterKey')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onPress={onSkip} data-cy="setup-license-skip">
          {t('request.skip')}
        </Button>
        <Button variant="ghost" onPress={onBack}>
          {t('back')}
        </Button>
      </div>
    </>
  );
}
