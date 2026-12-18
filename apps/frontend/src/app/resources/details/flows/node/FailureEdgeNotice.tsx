import { Button } from '@heroui/react';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { NodeNotice } from './NodeNotice';

export interface FailureEdgeNoticeProps {
  t: TFunction;
  onUseFailureOutput: () => void;
}

/** Warns under a node card that its Failure edge never runs, with a button that sets On failure to the failure output. */
export function FailureEdgeNotice({ t, onUseFailureOutput }: Readonly<FailureEdgeNoticeProps>) {
  return (
    <NodeNotice className="text-warning">
      <span className="flex flex-col items-start gap-1">
        {t('nodes.failureEdgeNeverFires.message')}
        <Button size="sm" variant="secondary" onPress={onUseFailureOutput}>
          {t('nodes.failureEdgeNeverFires.fix')}
        </Button>
      </span>
    </NodeNotice>
  );
}
