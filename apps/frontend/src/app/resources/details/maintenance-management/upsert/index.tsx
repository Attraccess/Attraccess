import { StandardDrawer } from '@attraccess/plugins-frontend-ui';
import { useOverlayState } from '@heroui/react';
import { useCallback, useState } from 'react';
import { MaintenanceForm } from './MaintenanceForm';

interface Props {
  resourceId: number;
  children: (onOpen: () => void) => React.ReactNode;
}

export function ResourceMaintenanceUpsertModal(props: Props) {
  const { resourceId, children: activator } = props;
  const { isOpen, open, setOpen, close } = useOverlayState();

  // The key of the form, so it starts fresh even when the drawer is opened again while it is still closing.
  const [opening, setOpening] = useState(0);
  const openFresh = useCallback(() => {
    setOpening((count) => count + 1);
    open();
  }, [open]);

  return (
    <>
      {activator(openFresh)}
      <StandardDrawer isOpen={isOpen} onOpenChange={setOpen}>
        <MaintenanceForm key={opening} resourceId={resourceId} onSaved={close} />
      </StandardDrawer>
    </>
  );
}
