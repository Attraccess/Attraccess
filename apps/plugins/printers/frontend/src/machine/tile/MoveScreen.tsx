// Home and move the axes, after somebody said that the build space is clear.
import { useState } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { heightTitle, moveTo, padTitle, type Direction } from '../../../../shared/machine/axes';
import { canHandle, isFree, isWorking } from '../../../../shared/machine/canHandle';
import { HeightButtons } from './HeightButtons';
import { MovePad } from './MovePad';
import type { Operate } from './useOperate';

export function MoveScreen({ view, isShown, operate }: { view: MachineView; isShown: boolean; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const [isUnlocked, setIsUnlocked] = useState(false);
  const isPossible = canHandle(view) && isFree(view) && !isWorking(view);
  // Whatever begins in the printer meanwhile ends the promise that nothing is in the way. Homing is a move itself.
  if (isUnlocked && !isPossible && view.filament.operation?.step !== 'homing') setIsUnlocked(false);
  // Who comes back later has to look again.
  if (isUnlocked && !isShown) setIsUnlocked(false);
  const isLocked = !isUnlocked || !isPossible || operate.busy !== null;
  const mayMove = !isLocked && view.homed !== false;
  const move = (direction: Direction, millimetres: number) => {
    const { axis, sign } = moveTo(direction, view.bedAxis);
    void operate.run('move', { action: 'move', axis, millimetres: sign * millimetres });
  };
  const nameOf = (direction: Direction, millimetres: number) =>
    `${t(`machine.${moveTo(direction, view.bedAxis).label}`)}, ${millimetres} mm`;
  const isHomeMissing = isUnlocked && view.homed === false;
  return (
    <div className="pr:flex pr:h-full pr:flex-col pr:gap-3 pr:text-sm" data-cy="printers-move">
      <div className="pr:flex pr:flex-1 pr:items-center pr:justify-center pr:gap-3 pr:@lg:gap-6">
        <div className="pr:flex pr:min-w-0 pr:max-w-50 pr:flex-1 pr:flex-col pr:items-center pr:gap-1 pr:@lg:max-w-52.5">
          <span className="pr:text-[13px] pr:text-muted">{t(`machine.${padTitle(view.bedAxis)}`)}</span>
          <MovePad
            isLocked={isLocked}
            mayMove={mayMove}
            nameOf={nameOf}
            onMove={move}
            onHome={() => void operate.run('home', { action: 'home' })}
          />
        </div>
        <div className="pr:flex pr:w-26 pr:shrink-0 pr:flex-col pr:items-center pr:gap-1 pr:@lg:w-30">
          <span className="pr:text-center pr:text-[13px] pr:text-muted">
            {t(`machine.${heightTitle(view.bedAxis)}`)}
          </span>
          <HeightButtons mayMove={mayMove} nameOf={nameOf} onMove={move} />
        </div>
      </div>
      <div
        className="pr:flex pr:min-h-14 pr:flex-wrap pr:items-center pr:gap-2 pr:rounded-3xl pr:bg-surface-secondary pr:px-3 pr:py-2"
        role="status"
        data-cy="printers-move-lock"
      >
        {!isPossible && !isUnlocked ? (
          <span>{t(view.state === 'paused' ? 'machine.notPaused' : 'machine.moveNotNow')}</span>
        ) : (
          <>
            <span className="pr:min-w-40 pr:flex-1">
              {t(isHomeMissing ? 'machine.notHomed' : isUnlocked ? 'machine.unlocked' : 'machine.isClear')}
            </span>
            <Button
              variant={isUnlocked ? 'secondary' : 'primary'}
              onPress={() => setIsUnlocked(!isUnlocked)}
              data-cy="printers-move-unlock"
            >
              {t(isUnlocked ? 'machine.lock' : 'machine.unlock')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
