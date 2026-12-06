import { EmptyState, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Button, Spinner } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import { HistoryItem } from './HistoryItem';
import { useNodeHistory } from './useNodeHistory';

/**
 * The node's Actuation History, newest first, paged from the audit log. `showSubject` names the device on each entry,
 * for a page that cannot show the device itself.
 */
export function HistorySection({
  nodeId,
  enabled,
  showSubject = false,
}: Readonly<{ nodeId: string; enabled: boolean; showSubject?: boolean }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const history = useNodeHistory(nodeId, enabled);
  return (
    <section
      className="mt:flex mt:flex-col mt:gap-3 mt:rounded-xl mt:border mt:border-separator mt:p-4"
      data-cy="matter-history"
    >
      <h3 className="mt:font-semibold">{t('devices.history.title')}</h3>
      <p className="mt:text-sm mt:text-muted">{t('devices.history.text')}</p>
      {history.loading && (
        <Spinner size="sm" aria-label={t('devices.history.loading')} data-cy="matter-history-loading" />
      )}
      {history.error && (
        <StatusAlert status="warning" title={t('devices.history.unavailable')} data-cy="matter-history-error">
          {errorText(history.failure)}
        </StatusAlert>
      )}
      {!history.loading && !history.error && history.items.length === 0 && (
        <div data-cy="matter-history-empty">
          <EmptyState message={t('devices.history.empty')} />
        </div>
      )}
      {history.items.length > 0 && (
        <ul className="mt:flex mt:flex-col mt:gap-2">
          {history.items.map((entry) => (
            <HistoryItem key={entry.id} entry={entry} showSubject={showSubject} />
          ))}
        </ul>
      )}
      {history.moreError && (
        <StatusAlert status="warning" title={t('devices.history.moreError')} data-cy="matter-history-more-error">
          {history.moreError}
        </StatusAlert>
      )}
      {history.hasMore && (
        <div>
          <Button
            variant="tertiary"
            size="sm"
            isPending={history.loadingMore}
            onPress={() => void history.loadMore()}
            data-cy="matter-history-more"
          >
            {t('devices.history.more')}
          </Button>
        </div>
      )}
    </section>
  );
}
