// The printer inside a running session, for places that show only the session, such as a pinned machine.
import { useMatch } from 'react-router-dom';
import { PrinterPanel } from './PrinterPanel';

export function SessionPrinterCard({ resourceId }: { resourceId: number }) {
  // The page of the machine shows the full card below the session already.
  const page = useMatch('/resources/:resourceId/*');
  if (page?.params.resourceId === String(resourceId)) return null;
  return <PrinterPanel resourceId={resourceId} compact />;
}
