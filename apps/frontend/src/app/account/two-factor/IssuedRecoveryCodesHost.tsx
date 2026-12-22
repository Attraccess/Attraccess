import { useQueryClient } from '@tanstack/react-query';
import { useGetIdentityCheckOptionsKey, useGetTwoFactorStatusKey } from '@attraccess/react-query-client';
import { StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';
import { reloadPage } from '../../../utils/reloadPage';
import { RecoveryCodesDialog } from './RecoveryCodesDialog';
import { useIssuedRecoveryCodesStore } from './useIssuedRecoveryCodesStore';
import en from './en.json';
import de from './de.json';

/**
 * Shows the recovery codes of a new authenticator app until the user saved them. Mounted at the app root, outside the
 * two-factor gate and the sign-in state: a completed recovery ends every session, and the app may sign out (window
 * focus, a 401) before the user saved the codes.
 */
export function IssuedRecoveryCodesHost() {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const issued = useIssuedRecoveryCodesStore((state) => state.issued);
  const signInAgain = useIssuedRecoveryCodesStore((state) => state.signInAgain);
  const confirm = useIssuedRecoveryCodesStore((state) => state.confirm);

  return (
    <>
      {issued && (
        <RecoveryCodesDialog
          codes={issued.codes}
          onConfirmed={() => {
            confirm();
            // The status refreshes only now: the gate would otherwise move on before the codes were saved. A completed
            // recovery ended this session, so there is no status to read; the user signs in again instead.
            if (issued.completed) return;
            void queryClient.invalidateQueries({ queryKey: [useGetTwoFactorStatusKey] });
            void queryClient.invalidateQueries({ queryKey: [useGetIdentityCheckOptionsKey] });
          }}
        />
      )}
      <StatusDialog
        isOpen={signInAgain}
        onClose={reloadPage}
        status="info"
        title={t('recovery.completeTitle')}
        closeLabel={t('recovery.completeButton')}
        data-cy="two-factor-recovery-complete-dialog"
      >
        {t('recovery.completeMessage')}
      </StatusDialog>
    </>
  );
}
