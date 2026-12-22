import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { MAX_TREE_ENTRIES } from './runDataEntries';
import de from './de.json';
import en from './en.json';

/** Below the first {@link MAX_TREE_ENTRIES} keys of one level of the run data tree: how many more there are. */
export function RunDataTreeMore({ total }: Readonly<{ total: number }>) {
  const { t } = useTranslations({ en, de });
  const hidden = total - MAX_TREE_ENTRIES;
  if (hidden <= 0) return null;
  return (
    <li className="text-muted" data-cy="run-data-tree-more">
      {t('nodeEditorView.tree.more', { count: hidden })}
    </li>
  );
}
