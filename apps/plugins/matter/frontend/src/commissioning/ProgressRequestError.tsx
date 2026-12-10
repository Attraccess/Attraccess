import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import type { CommissioningRequestFailure } from './useCommissioningState';

/** A failed poll or cancel while the session runs (CommissioningFlow); other request failures show in their step. */
export function ProgressRequestError({ failure }: Readonly<{ failure: CommissioningRequestFailure | null }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  if (!failure || (failure.kind !== 'poll' && failure.kind !== 'cancel')) return null;
  const cancel = failure.kind === 'cancel';
  return (
    <StatusAlert
      status={cancel ? 'danger' : 'warning'}
      title={t(cancel ? 'commissioning.progress.cancelFailed' : 'commissioning.progress.pollError')}
      data-cy={cancel ? 'matter-progress-cancel-error' : 'matter-progress-error'}
    >
      {errorText(failure.error)}
    </StatusAlert>
  );
}
