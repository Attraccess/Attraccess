import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button, Chip, cn } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { useOverviewSections } from '../model/useOverviewSections';
import type { AttentionEntry } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

const DOT: Record<AttentionEntry['severity'], string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  accent: 'bg-accent',
};

export function AttentionRow({ item }: Readonly<{ item: AttentionEntry }>) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { openSection, closeSection } = useOverviewSections();
  const action = item.action;

  const run = () => {
    if (action?.section) return openSection(action.section);
    if (action?.href) {
      closeSection();
      return navigate(action.href);
    }
    action?.onPress?.();
  };

  return (
    <li
      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 rounded-lg bg-surface-secondary p-3 @md:grid-cols-[auto_minmax(0,1fr)_auto] @md:items-center"
      data-cy="resource-attention-item"
      data-severity={item.severity}
    >
      <span className={cn('mt-1.5 size-2.5 rounded-full @md:mt-0', DOT[item.severity])} aria-hidden />
      <div className="min-w-0">
        <div className="text-sm font-semibold leading-snug wrap-anywhere">
          {/* The dot shows the severity by colour only. */}
          <span className="sr-only">{t(`attention.severity.${item.severity}`)}: </span>
          {item.title}{' '}
          <Chip size="sm" variant="soft" className="align-middle">
            {item.source}
          </Chip>
        </div>
        {item.detail && <div className="mt-0.5 text-xs leading-snug text-muted wrap-anywhere">{item.detail}</div>}
      </div>
      {action && (
        <Button
          size="sm"
          variant="secondary"
          className="col-start-2 mt-2 justify-self-start @md:col-start-3 @md:mt-0"
          isPending={action.isPending}
          onPress={run}
        >
          {action.label}
        </Button>
      )}
    </li>
  );
}
