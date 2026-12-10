import { useGetOneResourceById } from '@attraccess/react-query-client';
import { CoinsIcon, FolderIcon, WrenchIcon } from 'lucide-react';
import { ReactNode } from 'react';
import { usePriceSummary } from '../../resourceBillingInfo/usePriceSummary';
import { useOverviewSections } from '../model/useOverviewSections';

const ICON = 'size-3.5 shrink-0';

/** Price, next booking, next service and groups in one line. */
export function FactsLine({ compact }: Readonly<{ compact?: boolean }>) {
  const { resourceId, sections } = useOverviewSections();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const price = usePriceSummary(resourceId);

  const facts: Array<{ key: string; icon?: ReactNode; label?: string; value: string }> = [];
  if (price) {
    const value = compact || !price.meters ? price.short : `${price.short} ${price.meters}`;
    facts.push({ key: 'price', icon: <CoinsIcon className={ICON} />, value });
  }
  for (const section of sections) {
    const { fact } = section.state;
    if (!fact) continue;
    const isService = section.key === 'maintenance';
    if (isService && compact) continue;
    facts.push({
      key: section.key,
      icon: fact.icon ?? (isService ? <WrenchIcon className={ICON} /> : section.icon),
      label: fact.label,
      value: fact.value,
    });
  }
  const groups = resource?.groups?.map((group) => group.name).join(', ');
  if (groups) facts.push({ key: 'groups', icon: <FolderIcon className={ICON} />, value: groups });

  if (!facts.length) return null;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" data-cy="resource-facts">
      {facts.map((fact) => (
        // Plugin icons come in any size; the line sets one.
        <li key={fact.key} className="inline-flex min-w-0 items-center gap-1 [&_svg]:size-3.5 [&_svg]:shrink-0">
          {fact.icon}
          <span className="wrap-anywhere">
            {fact.label} <span className="font-medium text-foreground">{fact.value}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
