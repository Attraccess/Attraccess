import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { LogInIcon, LogOutIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { RunDataTree } from './RunDataTree';
import { RunDataDisplayToggle, type RunDataDisplay } from './RunDataDisplayToggle';
import { ZoneHeading } from './ZoneHeading';
import { useDataZoneVariant } from './dataZoneContext';
import de from './de.json';
import en from './en.json';

interface Props {
  kind: 'input' | 'output';
  /** The data; undefined while there is none. */
  value: unknown;
  /** Where the data comes from, e.g. "From the test at 14:05". */
  source?: string;
  /** Next to the source line, e.g. reloading the input. */
  sourceAction?: ReactNode;
  /** The data was cut short: only the JSON view, no draggable paths. */
  truncated?: boolean;
  /** The JSON text of cut-short data, up to the cut. */
  truncatedText?: string;
  /** Tree keys can be dragged into template fields as value paths. */
  draggablePaths?: boolean;
  /** Above the data, e.g. why the step failed. */
  notice?: ReactNode;
  /** Shown instead of the data while there is none. */
  empty: ReactNode;
  /** Below the data, at the bottom of the column. */
  footer?: ReactNode;
}

const JSON_CLASS = 'overflow-auto whitespace-pre-wrap break-all rounded-md bg-default p-2 text-xs';

/**
 * The input or output of a step in the node dialog: a zone on the dialog's recessed background with where the data
 * comes from, and the data as a tree or as JSON. The data scrolls inside its zone.
 */
export function RunDataPanel({
  kind,
  value,
  source,
  sourceAction,
  truncated,
  truncatedText,
  draggablePaths = false,
  notice,
  empty,
  footer,
}: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const variant = useDataZoneVariant();
  const [display, setDisplay] = useState<RunDataDisplay>('tree');
  const hasValue = value !== undefined;
  const shown: RunDataDisplay = truncated ? 'json' : display;
  // Stringified once per value, and only while the JSON view shows it.
  const json = useMemo(
    () => (hasValue && shown === 'json' ? JSON.stringify(value, null, 2) : ''),
    [hasValue, shown, value],
  );
  const toggle = hasValue && !truncated ? <RunDataDisplayToggle value={display} onChange={setDisplay} /> : null;
  const headingId = `node-editor-${kind}`;

  return (
    <section
      aria-labelledby={variant === 'column' ? headingId : undefined}
      className={`flex h-full min-h-0 min-w-0 flex-col gap-3 ${variant === 'column' ? 'p-5' : 'px-1'}`}
      data-cy={`node-editor-${kind}`}
    >
      {variant === 'column' ? (
        <ZoneHeading
          id={headingId}
          icon={kind === 'input' ? <LogInIcon size={14} aria-hidden /> : <LogOutIcon size={14} aria-hidden />}
          label={t(`nodeEditorView.columns.${kind}`)}
          extra={toggle}
        />
      ) : toggle ? (
        <div className="self-end">{toggle}</div>
      ) : null}
      {source || sourceAction ? (
        <div className="flex items-center gap-2 text-xs text-muted">
          {source ? <span>{source}</span> : null}
          {sourceAction}
        </div>
      ) : null}
      {notice}
      {truncated ? (
        <p role="status" className="text-sm text-warning">
          {t('nodeEditorView.truncated')}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {truncated && truncatedText ? (
          <pre className={JSON_CLASS} data-cy="run-data-json">
            <code>{truncatedText}…</code>
          </pre>
        ) : null}
        {!hasValue && !truncated ? empty : null}
        {hasValue && shown === 'tree' ? <RunDataTree value={value} draggablePaths={draggablePaths} /> : null}
        {hasValue && shown === 'json' ? (
          <pre className={JSON_CLASS} data-cy="run-data-json">
            <code>{json}</code>
          </pre>
        ) : null}
      </div>
      {footer}
    </section>
  );
}
