import { useState } from 'react';
import { RecentlyUsedStartButton } from './RecentlyUsedStartButton';
import { RecentlyUsedStartFlow } from './RecentlyUsedStartFlow';

/**
 * Start for one row. The start flow, with its requests for the machine, its readiness and its forms, is mounted only
 * by the first press, so a tile of seven machines asks nothing per row until one is started. From then on it stays
 * mounted, so a dialog the user is filling in survives a list refresh that no longer offers Start. Inert in the
 * gallery preview.
 */
export function RecentlyUsedStart({
  resource,
  isIconOnly,
  isPreview,
  showButton,
  onStarted,
  onStartFailed,
}: Readonly<{
  resource: { id: number; name: string };
  isIconOnly: boolean;
  isPreview: boolean;
  /** The list offers Start: the user may start the machine right now and does not run it already. */
  showButton: boolean;
  onStarted: () => void;
  onStartFailed: () => void;
}>) {
  const [presses, setPresses] = useState(0);
  const [isStarting, setIsStarting] = useState(false);

  return (
    <>
      {showButton && (
        <RecentlyUsedStartButton
          name={resource.name}
          isIconOnly={isIconOnly}
          isPending={isStarting}
          onPress={isPreview ? undefined : () => setPresses((count) => count + 1)}
        />
      )}
      {presses > 0 && (
        <RecentlyUsedStartFlow
          resourceId={resource.id}
          presses={presses}
          onStartingChange={setIsStarting}
          onStarted={onStarted}
          onStartFailed={onStartFailed}
        />
      )}
    </>
  );
}
