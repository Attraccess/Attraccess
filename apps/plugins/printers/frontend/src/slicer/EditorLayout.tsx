// The editor as a full page: the canvas takes all of it, everything else floats on top. Beside the canvas on a wide
// screen, in a sheet at its bottom on a phone.
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';
import { FloatingCard } from './FloatingCard';
import type { Insets } from './scene/stage';
import { useSize } from './useSize';

/** What is left of the canvas for what is drawn on it. */
export interface Room {
  /** The settings are in a sheet at the bottom. */
  isSheet: boolean;
  /** The tools stand in more than one where the canvas is too low for them. */
  toolColumns: 1 | 2 | 3;
  /** Covered by the panel or the sheet. */
  insets: Insets;
  /** How much the main action covers at the bottom right while the panel is closed. */
  corner: number;
  /** How wide that is, where the canvas is so low that the plate has to stand beside it. */
  cornerWidth: number;
}

const PANEL_WIDTH = 360;
const SHEET_BELOW = 640;
/** How much of the height the notes may take beside open settings, and in a low window. */
const NOTES_SHARE = 0.35;
const LOW_NOTES_SHARE = 0.2;
const LOW = 400;
/** The tools in one column, with the closed list of parts below them. */
const TOOLS_HEIGHT = 510;
/** The same in two columns. */
const TWO_COLUMNS_HEIGHT = 285;

export function EditorLayout({
  header,
  switcher,
  quick,
  canvas,
  top,
  body,
  notes,
  action,
  summary,
  isPanelOpen,
  sheetLabel,
}: {
  header: (switcher: ReactNode) => ReactNode;
  /** Prepare or preview. */
  switcher: ReactNode;
  /** Beside it on a phone, where the header has no room: the printer and whether the file is saved. */
  quick: ReactNode;
  canvas: (room: Room) => ReactNode;
  /** Stays above what is scrolled. */
  top: ReactNode;
  /** The only part that scrolls. */
  body: ReactNode;
  /** What is to be known; scrolled by itself when that is much. */
  notes: ReactNode;
  /** The main action, always in sight. */
  action: ReactNode;
  /** What the closed sheet says. */
  summary: ReactNode;
  isPanelOpen: boolean;
  /** Names the button that opens the sheet. */
  sheetLabel: string;
}) {
  const { t } = usePrinterTranslations();
  const [area, { width, height }] = useSize();
  const [isSheetOpen, setSheetOpen] = useState(false);
  const isSheet = width > 0 && width < SHEET_BELOW && height > width * 0.9;
  const [sheet, { height: sheetHeight }] = useSize();
  const [panel, { height: panelHeight }] = useSize();
  /** The closed sheet: the view must not jump when it is opened over it. */
  const closedHeight = useRef(0);
  if (!isSheetOpen && sheetHeight) closedHeight.current = sheetHeight;
  const content = useId();
  const panelWidth = width ? Math.min(PANEL_WIDTH, Math.round(width * 0.46)) : PANEL_WIDTH;
  const insets: Insets = isSheet
    ? { left: 0, right: 0, top: 48, bottom: closedHeight.current }
    : { left: 0, right: isPanelOpen ? panelWidth + 12 : 0, top: 0, bottom: 0 };
  const free = height ? height - insets.top - insets.bottom : Infinity;
  const room: Room = {
    isSheet,
    toolColumns: free >= TOOLS_HEIGHT ? 1 : free >= TWO_COLUMNS_HEIGHT ? 2 : 3,
    insets,
    corner: isSheet || isPanelOpen ? 0 : panelHeight + 12,
    cornerWidth: isSheet || isPanelOpen || free >= TOOLS_HEIGHT ? 0 : panelWidth + 12,
  };

  const maxNotes = height ? Math.round(height * (height < LOW ? LOW_NOTES_SHARE : NOTES_SHARE)) : undefined;
  const foot = (isBounded: boolean) => (
    <div
      className={`pr:flex pr:min-h-0 pr:flex-col pr:gap-3 pr:px-4 pr:py-3 ${isBounded ? 'pr:shrink-0 pr:border-t pr:border-border' : ''}`}
    >
      <div
        style={{ maxHeight: isBounded ? maxNotes : undefined }}
        className="pr:min-h-0 pr:overflow-y-auto pr:overscroll-contain pr:has-[>:empty]:hidden"
        data-cy="printers-slicer-notes"
      >
        {notes}
      </div>
      <div className="pr:shrink-0">{action}</div>
    </div>
  );

  const sheetView = () => (
    <div
      ref={sheet}
      className="pr:absolute pr:inset-x-0 pr:bottom-0 pr:flex pr:max-h-[calc(100%-3rem)] pr:flex-col pr:rounded-t-2xl pr:border-t pr:border-border pr:bg-surface pr:shadow-lg"
      data-cy="printers-slicer-sheet"
    >
      <div className="pr:flex pr:shrink-0 pr:items-center pr:justify-between pr:gap-3 pr:px-4 pr:pt-3">
        <div className="pr:min-w-0 pr:text-sm">{summary}</div>
        <Button
          size="sm"
          variant="secondary"
          aria-expanded={isSheetOpen}
          aria-controls={content}
          onPress={() => setSheetOpen((open) => !open)}
          className="pr:shrink-0"
        >
          {isSheetOpen ? <ChevronDownIcon className="pr:size-4" /> : <ChevronUpIcon className="pr:size-4" />}
          {isSheetOpen ? t('common.close') : sheetLabel}
        </Button>
      </div>
      {isSheetOpen && (
        <div id={content} className="pr:flex pr:min-h-0 pr:flex-1 pr:flex-col">
          <div className="pr:shrink-0 pr:border-b pr:border-border pr:px-4 pr:py-3">{top}</div>
          <div className="pr:min-h-0 pr:flex-1 pr:overflow-y-auto pr:overscroll-contain pr:px-4 pr:py-4">{body}</div>
        </div>
      )}
      {foot(isSheetOpen)}
    </div>
  );

  const panelView = () => (
    <FloatingCard
      label={t('slicer.panel.label')}
      dataCy="printers-slicer-panel"
      className={`pr:absolute pr:right-3 pr:bottom-3 pr:flex pr:min-h-0 pr:flex-col pr:overflow-hidden ${isPanelOpen ? 'pr:top-3' : 'pr:max-h-[calc(100%-1.5rem)]'}`}
    >
      <div ref={panel} style={{ width: panelWidth }} className="pr:flex pr:min-h-0 pr:flex-1 pr:flex-col">
        {isPanelOpen && (
          <>
            <div className="pr:shrink-0 pr:border-b pr:border-border pr:px-4 pr:py-3">{top}</div>
            <div className="pr:min-h-0 pr:flex-1 pr:overflow-y-auto pr:overscroll-contain pr:px-4 pr:py-4">{body}</div>
          </>
        )}
        {foot(isPanelOpen)}
      </div>
    </FloatingCard>
  );

  return (
    <div className="pr:flex pr:h-full pr:min-h-0 pr:flex-col" data-cy="printers-slicer-editor">
      {header(isSheet ? null : switcher)}
      <div
        ref={area}
        className="pr:relative pr:min-h-0 pr:flex-1 pr:overflow-hidden pr:bg-linear-to-b pr:from-background pr:to-surface-secondary"
      >
        {canvas(room)}
        {isSheet && (
          <div className="pr:pointer-events-none pr:absolute pr:inset-x-3 pr:top-2 pr:flex pr:items-center pr:justify-between pr:gap-2 pr:*:pointer-events-auto">
            <div className="pr:shrink-0">{switcher}</div>
            {quick}
          </div>
        )}
        {isSheet ? sheetView() : panelView()}
      </div>
    </div>
  );
}
