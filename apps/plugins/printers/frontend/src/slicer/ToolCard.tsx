// The tools for the parts on the plate, over the canvas at its left.
import { useEffect, useRef, type ReactNode } from 'react';
import { Separator, Toolbar } from '@heroui/react';
import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import {
  ArrowDownToLineIcon,
  CopyIcon,
  LayoutGridIcon,
  MoveIcon,
  Redo2Icon,
  Rotate3dIcon,
  ScalingIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react';
import type { PlateObject } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import type { Room } from './EditorLayout';
import { FloatingCard } from './FloatingCard';
import { ModelButton } from './ModelButton';
import type { PlateTool } from './scene/plateScene';
import { ToolButton } from './ToolButton';

const TOOLS: { tool: PlateTool; icon: ReactNode }[] = [
  { tool: 'move', icon: <MoveIcon className="pr:size-4.5" /> },
  { tool: 'rotate', icon: <Rotate3dIcon className="pr:size-4.5" /> },
  { tool: 'size', icon: <ScalingIcon className="pr:size-4.5" /> },
  { tool: 'flat', icon: <ArrowDownToLineIcon className="pr:size-4.5" /> },
];

const COLUMNS = {
  1: 'pr:flex pr:flex-col pr:gap-0.5',
  2: 'pr:grid pr:grid-flow-row pr:grid-cols-2 pr:gap-0.5',
  3: 'pr:grid pr:grid-flow-row pr:grid-cols-3 pr:gap-0.5',
};

const isApple = () => /mac|iphone|ipad/i.test(navigator.platform);

export interface PlateActions {
  add: (file: File) => Promise<unknown>;
  arrange: () => void;
  copy: () => void;
  remove: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function ToolCard({
  tool,
  onTool,
  object,
  mayCopy,
  mayArrange,
  actions,
  columns,
}: {
  tool: PlateTool | null;
  onTool: (tool: PlateTool | null) => void;
  /** The selected part; its tools need one. */
  object: PlateObject | null;
  mayCopy: boolean;
  mayArrange: boolean;
  actions: PlateActions;
  columns: Room['toolColumns'];
}) {
  const { t } = usePrinterTranslations();
  const box = useRef<HTMLDivElement>(null);
  /** Pressed last: with its last step the button turns off and would let go of the focus. */
  const pressed = useRef<'undo' | 'redo' | null>(null);
  const { canUndo, canRedo } = actions;
  useEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    const isOff = (last === 'undo' && !canUndo) || (last === 'redo' && !canRedo);
    if (isOff)
      box.current
        ?.querySelector<HTMLElement>(`[data-cy=printers-slicer-${last === 'undo' ? 'redo' : 'undo'}]`)
        ?.focus({ preventScroll: true });
  }, [canUndo, canRedo]);
  const step = (which: 'undo' | 'redo') => () => {
    pressed.current = which;
    actions[which]();
  };
  const command = isApple() ? '⌘' : `${t('slicer.tools.ctrl')}+`;
  const shift = isApple() ? '⇧' : `${t('slicer.tools.shift')}+`;
  const line = columns === 1 && <Separator className="pr:mx-1 pr:my-0.5 pr:h-px pr:w-auto pr:self-stretch" />;
  return (
    <FloatingCard ref={box} className="pr:max-h-full pr:shrink-0 pr:overflow-y-auto pr:p-1.5">
      <Toolbar
        orientation={columns === 1 ? 'vertical' : 'horizontal'}
        aria-label={t('slicer.tools.label')}
        className={COLUMNS[columns]}
      >
        <ModelButton isTool label={t('slicer.prepare.add')} onFile={actions.add} />
        {line}
        {TOOLS.map(({ tool: item, icon }) => (
          <ToolButton
            key={item}
            label={t(`slicer.tools.${item}`)}
            icon={icon}
            isActive={tool === item}
            isDisabled={!object}
            onPress={() => onTool(tool === item ? null : item)}
            dataCy={`printers-slicer-tool-${item}`}
          />
        ))}
        {line}
        <ToolButton
          label={t('slicer.prepare.arrange')}
          icon={<LayoutGridIcon className="pr:size-4.5" />}
          isDisabled={!mayArrange}
          onPress={actions.arrange}
        />
        <ToolButton
          label={t('slicer.object.copy')}
          icon={<CopyIcon className="pr:size-4.5" />}
          isDisabled={!object || !mayCopy}
          onPress={actions.copy}
        />
        <ConfirmableButton
          // Goes away with the part it deleted: its dialog would give the focus back to a button that is off by then.
          key={object?.id ?? 'none'}
          status="error"
          label={t('slicer.object.delete')}
          confirm={{
            title: t('slicer.object.deleteTitle'),
            message: t('slicer.object.deleteText', { name: object?.name ?? '' }),
          }}
          onConfirm={actions.remove}
          renderActivator={(open) => (
            <ToolButton
              label={t('slicer.object.delete')}
              icon={<Trash2Icon className="pr:size-4.5" />}
              isDisabled={!object}
              onPress={open}
            />
          )}
        />
        {line}
        <ToolButton
          label={t('slicer.tools.undo')}
          shortcut={`${command}Z`}
          icon={<Undo2Icon className="pr:size-4.5" />}
          isDisabled={!canUndo}
          onPress={step('undo')}
          dataCy="printers-slicer-undo"
        />
        <ToolButton
          label={t('slicer.tools.redo')}
          shortcut={`${shift}${command}Z`}
          icon={<Redo2Icon className="pr:size-4.5" />}
          isDisabled={!canRedo}
          onPress={step('redo')}
          dataCy="printers-slicer-redo"
        />
      </Toolbar>
    </FloatingCard>
  );
}
