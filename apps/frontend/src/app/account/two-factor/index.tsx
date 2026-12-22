import { Alert, AlertContent, AlertDescription, AlertTitle, Input, Label, Skeleton, TextField } from '@heroui/react';
import { OneTimeCodeInput } from '../../../components/OneTimeCodeInput';
import { useQueryClient } from '@tanstack/react-query';
import { QRCode } from 'react-qrcode-logo';
import { useCallback, useMemo, useState } from 'react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import { RecoveryCodesSection } from './RecoveryCodesSection';
import { useIssuedRecoveryCodesStore } from './useIssuedRecoveryCodesStore';
import {
  TwoFactorSetupResponseDto,
  useDisableTwoFactor,
  useGetIdentityCheckOptionsKey,
  useGetTwoFactorStatus,
  useSetupTwoFactor,
  useVerifyTwoFactor,
} from '@attraccess/react-query-client';

import en from './en.json';
import de from './de.json';

export function TwoFactorCard() {
  const { t } = useTranslations({ en, de });
  const { showToast } = useToastMessage();
  const queryClient = useQueryClient();
  const { data: status, isLoading, refetch } = useGetTwoFactorStatus();

  const [setupData, setSetupData] = useState<TwoFactorSetupResponseDto | null>(null);
  const [setupCode, setSetupCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  // The codes of a new authenticator app are shown once, by IssuedRecoveryCodesHost at the app root.
  const showIssuedCodes = useIssuedRecoveryCodesStore((state) => state.show);

  // A recovery session: the user replaces a lost authenticator app instead of turning two-factor on.
  const recoveryRequired = !!status?.recoveryRequired;

  const { mutateAsync: startSetup, isPending: isSettingUp } = useSetupTwoFactor();
  const { mutateAsync: verifySetup, isPending: isVerifying } = useVerifyTwoFactor();
  const { mutateAsync: disableTwoFactor, isPending: isDisabling } = useDisableTwoFactor();

  const refreshStatus = useCallback(async () => {
    // Other forms on the page ask for the authenticator code only while two-factor is on.
    void queryClient.invalidateQueries({ queryKey: [useGetIdentityCheckOptionsKey] });
    await refetch();
  }, [queryClient, refetch]);

  const handleStartSetup = useCallback(async () => {
    try {
      const response = await startSetup();
      setSetupData(response);
      setSetupCode('');
    } catch (error) {
      console.error('Failed to start 2FA setup', error);
      showToast({ title: t('errors.setupFailed'), type: 'error' });
    }
  }, [startSetup, showToast, t]);

  const handleVerify = useCallback(async () => {
    if (!setupCode.trim()) {
      return;
    }

    try {
      const result = await verifySetup({ body: { code: setupCode.trim() } });
      const completed = !!result?.recoveryCompleted;
      setSetupData(null);
      setSetupCode('');
      if (result?.recoveryCodes?.length) {
        // The status refreshes once the codes are confirmed: the gate would unmount this card first. A completed
        // recovery also ends this session, so the codes live outside this card.
        showIssuedCodes({ codes: result.recoveryCodes, completed });
      } else {
        await refreshStatus();
      }
      showToast({
        title: t(completed || recoveryRequired ? 'success.recoveryCompleted' : 'success.enabled'),
        type: 'success',
      });
    } catch (error) {
      console.error('Failed to verify 2FA setup', error);
      showToast({ title: t('errors.verifyFailed'), type: 'error' });
    }
  }, [recoveryRequired, refreshStatus, setupCode, showIssuedCodes, showToast, t, verifySetup]);

  const handleDisable = useCallback(async () => {
    if (!disableCode.trim()) {
      return;
    }

    try {
      await disableTwoFactor({ body: { code: disableCode.trim() } });
      setDisableCode('');
      await refreshStatus();
      showToast({ title: t('success.disabled'), type: 'success' });
    } catch (error) {
      console.error('Failed to disable 2FA', error);
      showToast({ title: t('errors.disableFailed'), type: 'error' });
    }
  }, [disableCode, disableTwoFactor, refreshStatus, showToast, t]);

  const isBusy = isSettingUp || isVerifying || isDisabling;
  const showSetup = !status?.enabled || recoveryRequired;
  const shouldShowSetupDetails = showSetup && setupData;

  const policyWarning = useMemo(() => {
    if (!status?.required || status.enabled) {
      return null;
    }
    return t('policy.requiredWarning');
  }, [status?.enabled, status?.required, t]);

  if (isLoading) {
    return <Skeleton className="w-full h-10" />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="text-sm font-medium">{t('status.label')}</div>
        <div className="text-sm text-default-500">
          {recoveryRequired ? t('status.recovery') : status?.enabled ? t('status.enabled') : t('status.disabled')}
        </div>
      </div>

      {policyWarning && (
        <Alert status="warning">
          <AlertContent>
            <AlertTitle>{t('policy.title')}</AlertTitle>
            <AlertDescription>{policyWarning}</AlertDescription>
          </AlertContent>
        </Alert>
      )}

      {showSetup && (
        <div className="flex flex-col gap-4">
          <Button onPress={handleStartSetup} isPending={isSettingUp} isDisabled={isBusy}>
            {setupData
              ? t('setup.regenerateButton')
              : t(recoveryRequired ? 'setup.recoveryStartButton' : 'setup.startButton')}
          </Button>

          {shouldShowSetupDetails && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col items-center gap-2">
                <QRCode value={setupData.otpauthUrl} size={200} />
                <div className="text-xs text-default-500">{t('setup.scanHint')}</div>
              </div>

              <TextField value={setupData.secret} isReadOnly>
                <Label>{t('setup.secretLabel')}</Label>
                <Input />
              </TextField>

              <OneTimeCodeInput
                label={t('setup.codeLabel')}
                value={setupCode}
                onChange={setSetupCode}
                isDisabled={isBusy}
                data-cy="two-factor-setup-code-input"
              />

              <Button onPress={handleVerify} isPending={isVerifying} isDisabled={isBusy || !setupCode.trim()}>
                {t(recoveryRequired ? 'setup.recoveryVerifyButton' : 'setup.verifyButton')}
              </Button>
            </div>
          )}
        </div>
      )}

      {!showSetup && (
        <div className="flex flex-col gap-4">
          <RecoveryCodesSection remaining={status?.recoveryCodesRemaining ?? 0} onChanged={refreshStatus} />
          <OneTimeCodeInput
            label={t('disable.codeLabel')}
            value={disableCode}
            onChange={setDisableCode}
            isDisabled={isBusy}
            data-cy="two-factor-disable-code-input"
          />
          <Button
            variant="danger"
            onPress={handleDisable}
            isPending={isDisabling}
            isDisabled={isBusy || !disableCode.trim()}
          >
            {t('disable.button')}
          </Button>
        </div>
      )}
    </div>
  );
}
