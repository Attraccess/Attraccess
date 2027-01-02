import { Chip } from '@heroui/react';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const CHIP_COLORS = { ok: 'success', failed: 'danger', not_tested: 'warning', skipped: 'default' } as const;

interface CheckRowProps {
  name: string;
  status: keyof typeof CHIP_COLORS;
  detail?: string | null;
}

/** One part of the site test with its outcome. */
export function CheckRow({ name, status, detail }: Readonly<CheckRowProps>) {
  const { t } = useConnectionHelpTranslations();
  return (
    <li className="flex flex-col gap-1" data-cy={`connection-help-check-${name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{t(`site.checks.${name}`)}</span>
        <Chip color={CHIP_COLORS[status]}>{t(`site.status.${status}`)}</Chip>
      </div>
      {detail && <span className="text-sm text-muted">{t(`site.findings.${detail}`)}</span>}
    </li>
  );
}
