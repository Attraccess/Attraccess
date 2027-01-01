// The printer in a card of its own on the machine page: Print, Filament, Heat and Move as screens of one height.
import { Spinner, Tabs } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { MoveIcon, PrinterIcon, ThermometerIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { CommandError } from './CommandError';
import { screensOf, type TileScreen } from '../../../shared/machine/canHandle';
import { FilamentScreen } from './tile/FilamentScreen';
import { HeatScreen } from './tile/HeatScreen';
import { MoveScreen } from './tile/MoveScreen';
import { PrintScreen } from './tile/PrintScreen';
import { SpoolIcon } from './tile/SpoolIcon';
import { TileHeader } from './tile/TileHeader';
import { useOperate } from './tile/useOperate';
import { useMachineView } from './useMachineView';
import { useTileScreen } from './useTileScreen';

const ICONS: Record<TileScreen, ReactNode> = {
  print: <PrinterIcon className="pr:size-5" aria-hidden />,
  filament: <SpoolIcon />,
  heat: <ThermometerIcon className="pr:size-5" aria-hidden />,
  move: <MoveIcon className="pr:size-5" aria-hidden />,
};

export function PrinterPanel({ resourceId }: { resourceId: number }) {
  const { t, language } = usePrinterTranslations();
  const { view, error, isLoading, reload } = useMachineView(resourceId);
  const screens: TileScreen[] = view ? screensOf(view) : ['print'];
  const [screen, show] = useTileScreen(screens);
  const operate = useOperate(view?.printerId ?? 0, reload);

  if (error && view === undefined) return <StatusAlert status="danger" title={errorText(error, language)} />;
  if (isLoading) return <Spinner />;
  if (!view) return null;

  const content: Record<TileScreen, ReactNode> = {
    print: <PrintScreen resourceId={resourceId} view={view} isShown={screen === 'print'} onDone={reload} />,
    filament: <FilamentScreen view={view} operate={operate} onHeat={() => show('heat')} />,
    heat: <HeatScreen view={view} operate={operate} />,
    move: <MoveScreen view={view} isShown={screen === 'move'} operate={operate} />,
  };
  return (
    <div className="pr:@container pr:flex pr:flex-col pr:gap-4" data-cy="printers-card">
      <TileHeader view={view} onDone={reload} />
      <RefreshNotice error={error} />
      {screens.length === 1 ? (
        content.print
      ) : (
        <Tabs
          orientation="vertical"
          selectedKey={screen}
          onSelectionChange={(key) => show(key as TileScreen)}
          className="pr:flex pr:flex-col pr:gap-4 pr:@lg:flex-row"
        >
          <Tabs.List
            aria-label={t('card.screens')}
            className="pr:grid pr:shrink-0 pr:auto-cols-fr pr:grid-flow-col pr:content-start pr:gap-1 pr:p-0 pr:@lg:w-26 pr:@lg:grid-flow-row pr:@lg:border-r pr:@lg:border-separator pr:@lg:pr-3"
          >
            {screens.map((item) => (
              <Tabs.Tab
                key={item}
                id={item}
                className="pr:h-auto pr:min-w-0 pr:flex-col pr:gap-1 pr:rounded-3xl pr:px-1 pr:py-2 pr:text-[13px] pr:leading-tight pr:data-[selected=true]:bg-accent-soft pr:data-[selected=true]:font-semibold pr:data-[selected=true]:text-accent-soft-foreground"
                data-cy={`printers-screen-${item}`}
              >
                {ICONS[item]}
                {item === 'filament' && view.filament.problem && (
                  <span
                    className="pr:absolute pr:top-1.5 pr:right-1/3 pr:size-2 pr:rounded-full pr:bg-warning"
                    aria-hidden
                  />
                )}
                {t(`card.screen.${item}`)}
                {item === 'filament' && view.filament.problem && (
                  <>
                    {' '}
                    <span className="pr:sr-only">({t('card.needsHelp')})</span>
                  </>
                )}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {/* All screens lie on top of each other, so that the card keeps the height of the tallest. What hides them is not
              `inert`: a list or dialog that closes takes that attribute away from everything around it. */}
          <div className="pr:grid pr:min-w-0 pr:flex-1">
            {screens.map((item) => (
              <Tabs.Panel
                key={item}
                id={item}
                shouldForceMount
                className={`pr:m-0 pr:min-w-0 pr:p-0 pr:[grid-area:1/1] ${item === screen ? '' : 'pr:invisible'}`}
              >
                {content[item]}
              </Tabs.Panel>
            ))}
          </div>
        </Tabs>
      )}
      <CommandError error={operate.error} onClose={operate.clearError} />
    </div>
  );
}
