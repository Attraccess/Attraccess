import { SelectableCardList, StatusAlert, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Card, Spinner } from '@heroui/react';
import { isIpad } from './isIpad';
import { useCompanionTranslations } from './useCompanionTranslations';
import { useNewCompanionPcs } from './useNewCompanionPcs';

/** The PCs and iPads that registered while the page is open. Several may do so at once, so the user picks the one to open. */
export function NewCompanionPcs({ onOpen }: Readonly<{ onOpen: (deviceId: string) => void }>) {
  const { t } = useCompanionTranslations();
  const formatTime = useDateTimeFormatter({ showDate: false, showSeconds: true });
  const { pcs, hasError } = useNewCompanionPcs();

  return (
    <Card data-cy="companion-new-pcs">
      <Card.Header>
        <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
          {t('newPcs.title')}
        </Card.Title>
        <Card.Description>{t('newPcs.subtitle')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        {hasError && <StatusAlert status="warning" role="alert" title={t('newPcs.error')} />}
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          {pcs.length === 0 && <Spinner size="sm" aria-hidden />}
          {pcs.length === 0
            ? t('newPcs.waiting')
            : t(pcs.length === 1 ? 'newPcs.found.one' : 'newPcs.found.many', { count: pcs.length })}
        </p>
        {pcs.length > 0 && (
          <SelectableCardList
            aria-label={t('newPcs.title')}
            items={pcs}
            selectionMode="single"
            selectedId={null}
            onSelectionChange={(id) => id !== null && onOpen(id)}
            getItemId={({ id }) => String(id)}
            getItemTextValue={({ name }) => name}
            getItemDataCy={({ id }) => `companion-new-pc-${id}`}
            renderItem={(pc) => (
              <>
                <span className="font-medium wrap-anywhere">{pc.name}</span>
                <span className="text-sm text-muted">
                  {t(isIpad(pc) ? 'newPcs.ipadRegisteredAt' : 'newPcs.registeredAt', {
                    time: formatTime(pc.firstConnection),
                  })}
                </span>
              </>
            )}
          />
        )}
      </Card.Content>
    </Card>
  );
}
