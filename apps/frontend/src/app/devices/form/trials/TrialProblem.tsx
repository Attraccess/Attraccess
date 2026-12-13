import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useFormTranslations } from '../useFormTranslations';

/** Says that a test did not even start, unlike one that ran and found something wrong. */
export function TrialProblem({ problem }: Readonly<{ problem: string | null }>) {
  const { t } = useFormTranslations();
  if (problem === null) return null;
  return (
    <StatusAlert status="danger" title={t('trials.failed')}>
      {problem}
    </StatusAlert>
  );
}
