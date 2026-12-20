import { Chip } from '@heroui/react';
import { useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { NodeRunData } from './nodeRunData';
import { formatClockTime } from './formatClockTime';
import de from './de.json';
import en from './en.json';

const CHIP = {
  completed: { color: 'success', mark: '✓', key: 'test.nodeCompleted' },
  failed: { color: 'danger', mark: '✕', key: 'test.nodeFailed' },
  stopped: { color: 'accent', mark: '→', key: 'test.nodeInputLoaded' },
} as const;

/** On a canvas node: ✓ or ✕ and the time of the node in the newest test of this page. */
export function NodeTestResultChip({ result }: Readonly<{ result: Pick<NodeRunData, 'status' | 'at'> }>) {
  const { t } = useTranslations({ en, de });
  const language = useTranslationState((state) => state.language);
  if (!result.status) return null;
  const { color, mark, key } = CHIP[result.status];
  const time = result.at ? formatClockTime(result.at, language) : '';
  return (
    <Chip size="sm" variant="soft" color={color} className="shrink-0" data-cy={`flow-node-test-${result.status}`}>
      <span aria-hidden="true">
        {mark} {time}
      </span>
      <span className="sr-only">{t(key, { time })}</span>
    </Chip>
  );
}
