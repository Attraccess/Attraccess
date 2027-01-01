// The printer inside a running session, for places that show only the session, such as a pinned machine: the print
// itself, and the way to the machine page for the rest.
import { useMatch } from 'react-router-dom';
import { PinnedPrinter } from './PinnedPrinter';

export function SessionPrinterCard({ resourceId }: { resourceId: number }) {
  // The page of the machine has the printer in a card of its own.
  const page = useMatch('/resources/:resourceId/*');
  if (page?.params.resourceId === String(resourceId)) return null;
  return <PinnedPrinter resourceId={resourceId} />;
}
