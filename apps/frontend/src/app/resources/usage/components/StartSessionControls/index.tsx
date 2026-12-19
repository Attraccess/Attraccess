import { DoorControls } from './DoorControls';
import { MachineStartControls } from './MachineStartControls';
import { StartBlockedGate } from '../StartBlockedGate';
import { StartReadinessNotice } from '../StartReadinessNotice';
import { useStartSessionFlow } from './useStartSessionFlow';

export interface StartSessionControlsProps {
  resourceId: number;
  insufficientBalanceDesiredAmount?: number;
  /**
   * When true the user is not introduced but the resource allows supervision:
   * starting opens the supervisor-selection popup instead of starting directly.
   *
   * Resources whose supervisionMode is SUPERVISION_REQUIRED are handled regardless of this
   * prop — see `needsSupervisor` in `useStartSessionFlow`.
   */
  requiresSupervision?: boolean;
}

export function StartSessionControls(
  props: Readonly<StartSessionControlsProps> & React.HTMLAttributes<HTMLDivElement>,
) {
  const { resourceId, insufficientBalanceDesiredAmount, requiresSupervision, ...divProps } = props;
  const flow = useStartSessionFlow(resourceId, { insufficientBalanceDesiredAmount, requiresSupervision });
  const { resource, readiness, isNotReady, door } = flow;

  return (
    <div {...divProps}>
      <div className="space-y-4">
        {resource?.type === 'door' && (
          <DoorControls
            onLock={door.lock}
            onUnlock={door.unlock}
            onUnlatch={resource.separateUnlockAndUnlatch ? door.unlatch : undefined}
            onOpen={door.open}
            lockIsPending={door.lockIsPending}
            unlockIsPending={door.unlockIsPending}
            unlatchIsPending={door.unlatchIsPending}
            openIsPending={door.openIsPending}
            separateUnlockAndUnlatch={resource.separateUnlockAndUnlatch}
            accessOnly={resource.accessOnly}
          />
        )}
        {/* Plugins block session starts only (pre-start hook); door actions never pass that hook, so the door
            controls stay outside the gate. Gating here means every call site gets it, the maintenance view too. */}
        {resource?.type === 'machine' && (
          <StartBlockedGate resourceId={resourceId}>
            {isNotReady && <StartReadinessNotice readiness={readiness} />}
            <MachineStartControls
              isBlocked={isNotReady}
              selectedProjectId={flow.selectedProjectId}
              onProjectChange={flow.setSelectedProjectId}
              onStart={flow.start}
              onStartWithNotes={flow.startWithNotes}
              isStarting={flow.isStarting}
              needsSupervisor={flow.needsSupervisor}
            />
          </StartBlockedGate>
        )}
      </div>
      {flow.dialogs}
    </div>
  );
}
