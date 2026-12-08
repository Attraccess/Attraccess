import type { OverviewSection } from '../model/types';
import { SummaryCard } from './SummaryCard';

/** Two columns of summary cards; an odd last one spans both. */
export function SummaryGrid({ sections }: Readonly<{ sections: OverviewSection[] }>) {
  if (!sections.length) return null;
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {sections.map((section, index) => (
        <SummaryCard
          key={section.key}
          section={section}
          wide={sections.length % 2 === 1 && index === sections.length - 1}
        />
      ))}
    </div>
  );
}
