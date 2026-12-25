// Whether the print dialog of a machine is open and which file is chosen, kept in the URL: the machine page builds its
// cards anew when it changes between the phone and the desktop layout, which would close a dialog held in state.
// Shared by PrinterPanel and PrintFileDialog.
import { useLocation, useSearchParams } from 'react-router-dom';

const OPEN = 'print';
const FILE = 'printFile';

export function usePrintDialog(resourceId: number) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const isOpen = params.get(OPEN) === String(resourceId);

  const write = (open: boolean, fileId: number | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (open) next.set(OPEN, String(resourceId));
        else next.delete(OPEN);
        if (open && fileId !== null) next.set(FILE, String(fileId));
        else next.delete(FILE);
        return next;
      },
      { replace: true, state },
    );

  return {
    isOpen,
    fileId: isOpen ? Number(params.get(FILE)) || null : null,
    show: () => write(true, null),
    selectFile: (fileId: number | null) => write(true, fileId),
    close: () => write(false, null),
  };
}
