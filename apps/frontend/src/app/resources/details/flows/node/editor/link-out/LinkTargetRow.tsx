import { Chip } from '@heroui/react';
import { ExternalLinkIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, TFunction } from '@attraccess/plugins-frontend-ui';
import { flowEditorPath, type FlowOwner } from '../../../flowOwner';
import { receiverLabel, type ResolvedTarget } from './linkReceivers';

/** Whether the receivers the flow can reach are known yet. */
export type ReceiversState = 'loading' | 'error' | 'ready';

interface Props {
  t: TFunction;
  owner: FlowOwner;
  resolved: ResolvedTarget;
  /** Until the receivers are loaded, the row cannot tell whether its target still exists. */
  receiversState: ReceiversState;
  onRemove: () => void;
}

const PREFIX = 'nodes.link.out.editor.';

/** One chosen receiver of "Send to flow": its name, a link to its flow, a remove button and why it would fail a run. */
export function LinkTargetRow({ t, owner, resolved: { receiver, status }, receiversState, onRemove }: Readonly<Props>) {
  const receiversUnknown = receiversState !== 'ready';
  let label = t(`${PREFIX}unknownReceiver`);
  if (receiver) label = receiverLabel(receiver, owner);
  else if (receiversState === 'loading') label = t(`${PREFIX}loadingReceiver`);
  else if (receiversState === 'error') label = t(`${PREFIX}receiverNotLoaded`);

  return (
    <li
      className="flex flex-col gap-1 rounded-lg border border-default-200 p-2"
      data-cy="link-target"
      data-status={receiversUnknown ? 'unknown' : status}
    >
      <div className="flex flex-row items-center justify-between gap-2">
        <span className="min-w-0 wrap-anywhere text-sm">{label}</span>
        <div className="flex shrink-0 flex-row items-center gap-1">
          {receiver && (
            <Link
              to={flowEditorPath({ resourceId: receiver.resourceId, flowId: receiver.flowId })}
              target="_blank"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-accent"
              aria-label={t(`${PREFIX}goToFlow`, { flow: receiver.flowName })}
              title={t(`${PREFIX}goToFlow`, { flow: receiver.flowName })}
            >
              <ExternalLinkIcon aria-hidden className="h-4 w-4" />
            </Link>
          )}
          <Button isIconOnly variant="ghost" aria-label={t(`${PREFIX}remove`)} onPress={onRemove}>
            <XIcon aria-hidden />
          </Button>
        </div>
      </div>
      {status !== 'ok' && !receiversUnknown && (
        <Chip color="warning" variant="soft" className="self-start">
          <TriangleAlertIcon aria-hidden className="h-4 w-4" />
          {status === 'dangling'
            ? t(`${PREFIX}warnings.dangling`)
            : t(`${PREFIX}warnings.switchedOff`, { flow: receiver?.flowName ?? '' })}
        </Chip>
      )}
    </li>
  );
}
