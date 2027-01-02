import {
  Button,
  EmptyState,
  StatusAlert,
  TableDataLoadingIndicator,
  useDateTimeFormatter,
} from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useConfigurationRevisionsQuery, useRestoreRevisionMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { RevisionRow } from './RevisionRow';

/** How many versions the server returns per page. */
const PAGE = 20;

export function ConfigurationHistory({ controllerId }: { controllerId: number }) {
  const { t, tBackendMessage } = useWagoTranslations();
  const [offset, setOffset] = useState(0);
  const history = useConfigurationRevisionsQuery(controllerId, offset);
  const restore = useRestoreRevisionMutation(controllerId);
  const navigate = useNavigate();
  const formatDateTime = useDateTimeFormatter();
  const revisions = history.data?.revisions ?? [];

  return (
    <section aria-label={t('revisions.history')} className="wg:flex wg:flex-col wg:gap-4">
      {history.isPending && <TableDataLoadingIndicator label={t('revisions.loading')} />}
      {history.isError && (
        <StatusAlert
          status="danger"
          title={t('revisions.loadError', { error: tBackendMessage(history.error.message) })}
        />
      )}
      {restore.isError && (
        <StatusAlert status="danger" title={t('revisions.restoreError')}>
          {tBackendMessage(restore.error.message)}
        </StatusAlert>
      )}
      {history.data && revisions.length === 0 && (
        <EmptyState message={t(offset === 0 ? 'revisions.empty' : 'revisions.noOlder')} />
      )}
      {revisions.length > 0 && (
        <Card>
          <Card.Content>
            <ul className="wg:divide-y wg:divide-border">
              {revisions.map((revision) => (
                <RevisionRow
                  key={revision.revision}
                  revision={revision}
                  date={formatDateTime(revision.publishedAt)}
                  isDisabled={restore.isPending}
                  onRestore={() =>
                    restore.mutate(revision.revision, {
                      // The restored version is now the unapplied changes of the Configuration tab.
                      onSuccess: () => navigate(`/devices/wago/${controllerId}/configuration`),
                    })
                  }
                />
              ))}
            </ul>
          </Card.Content>
        </Card>
      )}
      {(offset > 0 || revisions.length === PAGE) && (
        <div className="wg:flex wg:gap-2">
          <Button variant="secondary" isDisabled={offset === 0} onPress={() => setOffset(offset - PAGE)}>
            {t('revisions.newer')}
          </Button>
          <Button variant="secondary" isDisabled={revisions.length < PAGE} onPress={() => setOffset(offset + PAGE)}>
            {t('revisions.older')}
          </Button>
        </div>
      )}
    </section>
  );
}
