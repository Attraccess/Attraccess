// The print of a pinned machine, and the way to its page for the rest.
import { Card } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { SlidersHorizontalIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePrinterTranslations } from '../i18n';
import { RefreshNotice } from '../shared/RefreshNotice';
import { LightButton } from './LightButton';
import { PrintActions } from './PrintActions';
import { PrintControls } from './PrintControls';
import { PrinterNotes } from './PrinterNotes';
import { PrintStatus } from './PrintStatus';
import { SessionHint } from './SessionHint';
import { screensOf } from '../../../shared/machine/canHandle';
import { FilamentHint } from './tile/FilamentHint';
import { TileChip } from './tile/TileChip';
import { screenPath } from './useTileScreen';
import { useMachineView } from './useMachineView';

export function PinnedPrinter({ resourceId }: { resourceId: number }) {
  const { t } = usePrinterTranslations();
  const navigate = useNavigate();
  const { view, error, reload } = useMachineView(resourceId);
  if (!view) return null;
  const more = screensOf(view).find((screen) => screen !== 'print');
  return (
    <Card data-cy="printers-session-card">
      <Card.Header className="pr:flex-row pr:flex-wrap pr:items-center pr:gap-2">
        <Card.Title>{view.name}</Card.Title>
        <TileChip view={view} />
        <span className="pr:flex-1" />
        <LightButton view={view} onDone={reload} />
      </Card.Header>
      <Card.Content className="pr:flex pr:flex-col pr:gap-3">
        <RefreshNotice error={error} />
        <PrintStatus view={view} />
        <PrinterNotes view={view} />
        <FilamentHint view={view} />
        <div className="pr:flex pr:flex-wrap pr:gap-2">
          <PrintControls view={view} onDone={reload} />
          <PrintActions resourceId={resourceId} view={view} onDone={reload} />
          {more && (
            <Button
              variant="tertiary"
              onPress={() => navigate(screenPath(resourceId, more))}
              data-cy="printers-more-controls"
            >
              <SlidersHorizontalIcon className="pr:size-4" /> {t('card.moreControls')}
            </Button>
          )}
        </div>
        <SessionHint view={view} />
      </Card.Content>
    </Card>
  );
}
