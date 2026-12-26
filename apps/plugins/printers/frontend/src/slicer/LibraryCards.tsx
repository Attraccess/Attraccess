// The files of the slicer page on a phone: one card each, opened by a tap anywhere on it.
import { Card } from '@heroui/react';
import { Link } from 'react-router-dom';
import { TableRowActions, type TableRowAction } from '@attraccess/plugins-frontend-ui';
import type { LibraryEntry } from '../../../shared/slicer/types';
import { StandingChips } from './StandingChips';

/** The name stretches over the whole card, so that the card is what is tapped. */
const STRETCHED = 'pr:text-left pr:font-medium pr:wrap-anywhere pr:after:absolute pr:after:inset-0 pr:cursor-pointer';

export function LibraryCards({
  entries,
  hrefOf,
  detailsOf,
  actionsOf,
  onOpen,
}: {
  entries: LibraryEntry[];
  /** The page a file opens; a sliced file has none and runs `onOpen`. */
  hrefOf: (entry: LibraryEntry) => string | undefined;
  detailsOf: (entry: LibraryEntry) => string;
  actionsOf: (entry: LibraryEntry) => TableRowAction[];
  onOpen: (entry: LibraryEntry) => void;
}) {
  return (
    <ul className="pr:flex pr:flex-col pr:gap-2" data-cy="printers-slicer-cards">
      {entries.map((entry) => {
        const href = hrefOf(entry);
        return (
          <li key={`${entry.kind}-${entry.id}`}>
            <Card className="pr:relative pr:gap-2">
              <div className="pr:flex pr:items-start pr:justify-between pr:gap-2">
                <span className="pr:flex pr:flex-col pr:items-start pr:min-w-0">
                  {href ? (
                    <Link className={STRETCHED} to={href}>
                      {entry.name}
                    </Link>
                  ) : (
                    <button type="button" className={STRETCHED} onClick={() => onOpen(entry)}>
                      {entry.name}
                    </button>
                  )}
                  <span className="pr:text-xs pr:text-muted">{detailsOf(entry)}</span>
                </span>
                <span className="pr:relative pr:z-10">
                  <TableRowActions itemName={entry.name} actions={actionsOf(entry)} />
                </span>
              </div>
              <StandingChips printers={entry.printers} />
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
