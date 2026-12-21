import { ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useMemo, useState, type ReactNode } from 'react';
import { RunDataTree } from './RunDataTree';
import de from './de.json';
import en from './en.json';

interface Props {
  /** The data; undefined while there is none. */
  value: unknown;
  /** Where the data comes from, e.g. "From the test at 14:05". */
  source?: string;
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
}

type Display = 'tree' | 'json';

/** The input or output of a step in the node dialog: where it comes from, and the data as a tree or as JSON. */
export function RunDataPanel({
  value,
  source,
  truncated,
  truncatedText,
  draggablePaths = false,
  notice,
  empty,
}: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const [display, setDisplay] = useState<Display>('tree');
  const hasValue = value !== undefined;
  const shown: Display = truncated ? 'json' : display;
  // Stringified once per value, and only while the JSON view shows it.
  const json = useMemo(
    () => (hasValue && shown === 'json' ? JSON.stringify(value, null, 2) : ''),
    [hasValue, shown, value],
  );

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {source ? <p className="text-sm text-muted">{source}</p> : null}
      {notice}
      {truncated ? (
        <p role="status" className="text-sm text-warning">
          {t('nodeEditorView.truncated')}
        </p>
      ) : null}
      {truncated && truncatedText ? (
        <pre
          className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md bg-default p-2 text-xs"
          data-cy="run-data-json"
        >
          <code>{truncatedText}…</code>
        </pre>
      ) : null}
      {!hasValue && !truncated ? empty : null}
      {hasValue && !truncated ? (
        <ToggleButtonGroup
          aria-label={t('nodeEditorView.display.label')}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[display]}
          onSelectionChange={(keys) => {
            const next = [...keys][0] as Display | undefined;
            if (next) setDisplay(next);
          }}
          size="sm"
        >
          <ToggleButton id="tree">{t('nodeEditorView.display.tree')}</ToggleButton>
          <ToggleButton id="json">{t('nodeEditorView.display.json')}</ToggleButton>
        </ToggleButtonGroup>
      ) : null}
      {hasValue && shown === 'tree' ? <RunDataTree value={value} draggablePaths={draggablePaths} /> : null}
      {hasValue && shown === 'json' ? (
        <pre className="max-h-96 overflow-auto rounded-md bg-default p-2 text-xs" data-cy="run-data-json">
          <code>{json}</code>
        </pre>
      ) : null}
    </div>
  );
}
