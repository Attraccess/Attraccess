// The bar above the canvas: back, the file and whether it is saved, prepare or preview, and the settings panel.
import type { ReactNode } from 'react';
import { Tooltip } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { PanelRightCloseIcon, PanelRightOpenIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';
import { SaveStatus, type SaveState } from './SaveStatus';
import { TitleBar } from './TitleBar';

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
    <TitleBar title={title} backTo={backTo} isPlain={!switcher} saved={switcher && <SaveStatus state={saveState} />}>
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
