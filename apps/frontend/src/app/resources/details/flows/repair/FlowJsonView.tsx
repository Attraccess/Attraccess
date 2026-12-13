import { Button } from '@heroui/react';
import { CopyIcon } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useCopyToClipboard } from '../../../../../hooks/useCopyToClipboard';
import { linesOfEntry } from './jsonLines';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

/** What the API puts in the place of login data. */
const REDACTED = '[redacted]';

interface Props {
  /** Formatted JSON, or a text that is none. */
  document: string;
  selectedNodeId: string | null;
}

/** The flow as text, read-only. The chosen node is marked and scrolled to. */
export function FlowJsonView({ document, selectedNodeId }: Readonly<Props>) {
  const { t } = useFlowRepairTranslations();
  const copy = useCopyToClipboard({ title: t('copyFailed.title'), description: t('copyFailed.description') });
  const boxRef = useRef<HTMLPreElement>(null);
  const markRef = useRef<HTMLElement>(null);

  const [before, marked, after] = useMemo(() => {
    const range = selectedNodeId === null ? null : linesOfEntry(document, 'nodes', selectedNodeId);
    if (!range) return [document, '', ''];
    const lines = document.split('\n');
    const part = (from: number, to?: number) => lines.slice(from, to).join('\n');
    return [`${part(0, range.start)}\n`, part(range.start, range.end), `\n${part(range.end)}`];
  }, [document, selectedNodeId]);

  useEffect(() => {
    if (!marked || !boxRef.current || !markRef.current) return;
    boxRef.current.scrollTop = markRef.current.offsetTop - 16;
    // On a narrow screen the text stands below the problems.
    boxRef.current.scrollIntoView?.({ block: 'nearest' });
  }, [marked]);

  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={t('json.title')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('json.title')}</h2>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => copy(document, { title: t('json.copied'), description: t('json.copiedDescription') })}
        >
          <CopyIcon size={14} />
          {t('json.copy')}
        </Button>
      </div>
      {document.includes(REDACTED) && <p className="text-sm text-muted">{t('json.masked')}</p>}
      <pre
        ref={boxRef}
        // The text scrolls, so the keyboard has to reach it.
        tabIndex={0}
        className="relative max-h-[60vh] overflow-auto rounded-lg border border-border bg-surface p-3 text-xs"
        data-cy="flow-repair-json"
      >
        {before}
        {marked && (
          <mark ref={markRef} className="block bg-warning-soft text-foreground" data-cy="flow-repair-json-mark">
            {marked}
          </mark>
        )}
        {/* The mark is a block and breaks the line itself. */}
        {marked ? after.slice(1) : after}
      </pre>
    </section>
  );
}
