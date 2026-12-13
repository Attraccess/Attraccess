import type { FlowRepairProblemDto } from '@attraccess/react-query-client';
import type { RepairProblemText } from './repairProblemText';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  problem: FlowRepairProblemDto;
  text: RepairProblemText;
  /** The setting as its editor calls it; null when it has no name. */
  fieldName: string | null;
}

/** One problem: why it is one, where it stands and what would solve it. */
export function RepairProblemItem({ problem, text, fieldName }: Readonly<Props>) {
  const { t } = useFlowRepairTranslations();
  const places = [
    { label: t('problems.field'), value: problem.field, name: fieldName },
    { label: t('problems.value'), value: problem.expression, name: null },
    { label: t('problems.message'), value: text.message, name: null },
  ].filter(({ value }) => value !== null && value !== '');

  return (
    <li className="flex flex-col gap-1 text-sm" data-cy="flow-repair-problem" data-code={problem.code}>
      <p className="wrap-anywhere">{text.why}</p>
      {places.map(({ label, value, name }) => (
        <p key={label} className="wrap-anywhere text-muted">
          {label}: {name && `${name} `}
          <code className="whitespace-pre-wrap">{value}</code>
        </p>
      ))}
      <p className="wrap-anywhere">
        <strong>{t('problems.fixLabel')}</strong> {text.fix}
      </p>
    </li>
  );
}
