import { FlowsUsingDevice } from '@attraccess/plugins-frontend-ui';

/** What deleting a device means, and which flows use it. Without a hardware ID no flow can use it. */
export function DeleteDeviceMessage({ hardwareId, text }: Readonly<{ hardwareId: string | null; text: string }>) {
  return (
    <div className="sh:flex sh:flex-col sh:gap-3">
      <p>{text}</p>
      {hardwareId !== null && <FlowsUsingDevice provider="shelly" deviceId={hardwareId} />}
    </div>
  );
}
