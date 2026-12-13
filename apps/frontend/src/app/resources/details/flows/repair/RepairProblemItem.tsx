import type { FlowRepairProblemDto } from '@attraccess/react-query-client';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  problem: FlowRepairProblemDto;
  text: { why: string; fix: string };
}

/** One problem: why it is one, where it stands and what would solve it. */
export function RepairProblemItem({ problem, text }: Readonly<Props>) {
  const { t } = useFlowRepairTranslations();
  const places = [
    { label: t('problems.field'), value: problem.field },
    { label: t('problems.value'), value: problem.expression },
  ].filter(({ value }) => value !== null && value !== '');

  return (
    <li className="flex flex-col gap-1 text-sm" data-cy="flow-repair-problem" data-code={problem.code}>
      <p className="wrap-anywhere">{text.why}</p>
      {places.map(({ label, value }) => (
        <p key={label} className="wrap-anywhere text-muted">
          {label}: <code className="whitespace-pre-wrap">{value}</code>
        </p>
      ))}
      <p className="wrap-anywhere">
        <strong>{t('problems.fixLabel')}</strong> {text.fix}
      </p>
    </li>
  );
}
