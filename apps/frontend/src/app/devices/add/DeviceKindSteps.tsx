import type { DeviceKindUi } from '@attraccess/plugins-frontend-sdk';

interface DeviceKindStepsProps {
  kind: DeviceKindUi;
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** Runs the kind's own add page inside the boundary's subtree, so a throw while it renders is caught there. */
export function DeviceKindSteps({ kind, onAdded, onCancel }: Readonly<DeviceKindStepsProps>) {
  return <>{kind.render({ onAdded, onCancel })}</>;
}
