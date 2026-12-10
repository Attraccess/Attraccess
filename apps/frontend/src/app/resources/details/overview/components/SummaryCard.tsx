import { Chip, cn, Skeleton } from '@heroui/react';
import { ChevronRightIcon } from 'lucide-react';
import { useOverviewSections } from '../model/useOverviewSections';
import type { OverviewSection } from '../model/types';

const TONE_TEXT = { danger: 'text-danger', warning: 'text-warning' } as const;

/** A section at a glance. Opens the full content in the drawer. */
export function SummaryCard({ section, wide }: Readonly<{ section: OverviewSection; wide?: boolean }>) {
  const { openSection } = useOverviewSections();
  const { summary, isLoading } = section.state;

  return (
    <button
      type="button"
      onClick={() => openSection(section.key)}
      aria-haspopup="dialog"
      className={cn(
        'flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-xl bg-surface p-3 text-left shadow-surface outline-accent focus-visible:outline-2',
        wide && 'col-span-2',
      )}
      data-cy={`resource-summary-${section.key}`}
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {/* Plugin icons come in any size; the tile sets one. */}
        <span className="shrink-0 [&_svg]:size-4">{section.icon}</span>
        <span className="truncate">{section.title}</span>
        {summary?.count ? (
          <Chip size="sm" color={summary.tone ?? 'default'} variant="soft" className="ml-auto">
            {summary.count}
          </Chip>
        ) : (
          <ChevronRightIcon className="ml-auto size-4 shrink-0 opacity-60" aria-hidden />
        )}
      </span>
      {isLoading && !summary ? (
        <Skeleton className="my-1 h-4 w-2/3 rounded" />
      ) : (
        // Without a count badge, the tone colours the value, which names the problem in words.
        <span
          className={cn(
            'text-sm font-semibold leading-snug wrap-anywhere',
            !summary?.count && summary?.tone && TONE_TEXT[summary.tone],
          )}
        >
          {summary?.value}
        </span>
      )}
      {summary?.hint && <span className="text-xs text-muted wrap-anywhere">{summary.hint}</span>}
    </button>
  );
}
