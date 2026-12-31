// The bar above the canvas: back, the file and whether it is saved, prepare or preview, and the settings panel.
import type { ReactNode } from 'react';
import { ToggleButton, ToggleButtonGroup, Tooltip } from '@heroui/react';
import { Button, PageHeader } from '@attraccess/plugins-frontend-ui';
import {
  BoxIcon,
  CheckIcon,
  LayersIcon,
  LoaderCircleIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  PrinterIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { usePrinterTranslations } from '../i18n';

/** What the canvas shows: the plate to work on or the finished slice. */
export type EditorSide = 'prepare' | 'preview';

export function SideSwitch({
  side,
  hasResult,
  onSide,
}: {
  side: EditorSide;
  /** Without one there is nothing to preview. */
  hasResult: boolean;
  onSide: (side: EditorSide) => void;
}) {
  const { t } = usePrinterTranslations();
  return (
    <ToggleButtonGroup
      aria-label={t('slicer.check.view')}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[side]}
      onSelectionChange={([next]) => next && onSide(next as EditorSide)}
    >
      {/* On a phone the name of the printer needs the room of the icons. */}
      <ToggleButton id="prepare">
        <BoxIcon aria-hidden className="pr:size-4 pr:max-sm:hidden" /> {t('slicer.tabs.prepare')}
      </ToggleButton>
      <ToggleButton id="preview" isDisabled={!hasResult}>
        <ToggleButtonGroup.Separator />
        <LayersIcon aria-hidden className="pr:size-4 pr:max-sm:hidden" /> {t('slicer.tabs.preview')}
      </ToggleButton>
    </ToggleButtonGroup>
  );
}

export type SaveState = 'saved' | 'saving' | 'failed';

const SAVE_ICONS = { saved: CheckIcon, saving: LoaderCircleIcon, failed: TriangleAlertIcon };

function Saved({ state, isIconOnly }: { state: SaveState; isIconOnly?: boolean }) {
  const { t } = usePrinterTranslations();
  const Icon = SAVE_ICONS[state];
  return (
    <span
      className={`pr:shrink-0 pr:text-sm ${state === 'failed' ? 'pr:text-danger' : 'pr:text-muted'}`}
      data-cy="printers-slicer-saved"
    >
      <Icon
        aria-hidden
        className={`pr:size-4 ${isIconOnly ? '' : 'pr:lg:hidden'} ${state === 'saving' ? 'pr:motion-safe:animate-spin' : ''}`}
      />
      <span className={isIconOnly ? 'pr:sr-only' : 'pr:max-lg:sr-only'}>{t(`slicer.saveState.${state}`)}</span>
    </span>
  );
}

/** What stands on the canvas of a phone instead of in the header. */
export function QuickHeader({
  saveState,
  printerName,
  isDisabled,
  onPrinter,
}: {
  saveState: SaveState;
  printerName: string;
  isDisabled: boolean;
  /** Asks for another printer. */
  onPrinter: () => void;
}) {
  const { t } = usePrinterTranslations();
  return (
    <div className="pr:flex pr:min-w-0 pr:items-center pr:gap-2">
      <Saved state={saveState} isIconOnly />
      <Button
        size="sm"
        variant="secondary"
        // The button puts its content into an element of its own, which must shrink too for a long name to be cut.
        className="pr:min-w-0 pr:*:min-w-0"
        aria-label={`${t('slicer.printer.label')}: ${printerName}, ${t('slicer.printer.change')}`}
        isDisabled={isDisabled}
        onPress={onPrinter}
      >
        <PrinterIcon aria-hidden className="pr:size-4 pr:shrink-0" />
        <span className="pr:truncate">{printerName}</span>
      </Button>
    </div>
  );
}

/** The bar with the way back and the name; `isPlain`: on a phone both are in the bar of the app, and nothing is left. */
export function TitleBar({
  title,
  backTo,
  isPlain = false,
  saved,
  children,
}: {
  title: string;
  backTo: string;
  isPlain?: boolean;
  saved?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={`pr:flex pr:shrink-0 pr:items-center pr:gap-3 pr:bg-surface pr:px-4 ${isPlain ? 'pr:md:border-b pr:md:border-border pr:md:py-2' : 'pr:border-b pr:border-border pr:py-2 pr:max-md:py-1.5'}`}
    >
      <div className="pr:flex pr:min-w-0 pr:flex-1 pr:items-center pr:gap-3">
        <div className="pr:min-w-0 pr:[&_h1]:text-lg pr:[&_h1]:truncate">
          <PageHeader title={title} backTo={backTo} noMargin />
        </div>
        {saved}
      </div>
      {children}
    </div>
  );
}

export function EditorHeader({
  title,
  backTo,
  saveState,
  switcher,
  isPanelOpen,
  onPanel,
}: {
  title: string;
  backTo: string;
  saveState: SaveState;
  /** Null where it stands on the canvas instead, as on a phone. */
  switcher: ReactNode;
  isPanelOpen: boolean;
  onPanel: (isOpen: boolean) => void;
}) {
  const { t } = usePrinterTranslations();
  const toggle = t(isPanelOpen ? 'slicer.panel.close' : 'slicer.panel.open');
  return (
    <TitleBar title={title} backTo={backTo} isPlain={!switcher} saved={switcher && <Saved state={saveState} />}>
      {switcher}
      {switcher && (
        <div className="pr:flex pr:flex-1 pr:justify-end">
          <Tooltip delay={300}>
            <Button
              isIconOnly
              variant="ghost"
              aria-label={toggle}
              aria-expanded={isPanelOpen}
              onPress={() => onPanel(!isPanelOpen)}
              data-cy="printers-slicer-panel-toggle"
            >
              {isPanelOpen ? (
                <PanelRightCloseIcon className="pr:size-5" />
              ) : (
                <PanelRightOpenIcon className="pr:size-5" />
              )}
            </Button>
            <Tooltip.Content placement="bottom">{toggle}</Tooltip.Content>
          </Tooltip>
        </div>
      )}
    </TitleBar>
  );
}
