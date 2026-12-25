// Whether the print dialog of a machine is open and which file is chosen, kept in the URL: the machine page builds its
// cards anew when it changes between the phone and the desktop layout, which would close a dialog held in state.
// Shared by PrinterPanel and PrintFileDialog.
import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

const OPEN = 'print';
const FILE = 'printFile';

export function usePrintDialog(resourceId: number) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const isOpen = params.get(OPEN) === String(resourceId);

  // An upload or a start may end after the person went elsewhere: it must neither reopen the dialog nor write to the
  // URL of another page, so what is current then counts and not what was when it began.
  const current = useRef({ isOpen, setParams, state });
  current.current = { isOpen, setParams, state };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const write = (open: boolean, fileId: number | null) => {
    if (!mounted.current) return;
    current.current.setParams(
      (before) => {
        const next = new URLSearchParams(before);
        if (open) next.set(OPEN, String(resourceId));
        else next.delete(OPEN);
        if (open && fileId !== null) next.set(FILE, String(fileId));
        else next.delete(FILE);
        return next;
      },
      { replace: true, state: current.current.state },
    );
  };

  return {
    isOpen,
    fileId: isOpen ? Number(params.get(FILE)) || null : null,
    show: () => write(true, null),
    selectFile: (fileId: number | null) => {
      if (current.current.isOpen) write(true, fileId);
    },
    close: () => {
      if (current.current.isOpen) write(false, null);
    },
  };
}
