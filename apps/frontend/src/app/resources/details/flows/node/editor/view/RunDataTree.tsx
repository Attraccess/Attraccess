import { Code } from '@heroui/react';
import { RunDataTreeEntry } from './RunDataTreeEntry';
import { runDataEntries } from './runDataEntries';

interface Props {
  value: unknown;
  /** Keys can be dragged into template fields as value paths. */
  draggablePaths: boolean;
}

/** Run data as a collapsible tree of keys and values; objects at the top level start expanded. */
export function RunDataTree({ value, draggablePaths }: Readonly<Props>) {
  if (typeof value !== 'object' || value === null) return <Code>{JSON.stringify(value)}</Code>;
  return (
    <ul className="flex flex-col gap-1 text-sm" data-cy="run-data-tree">
      {runDataEntries(value).map(([name, child]) => (
        <RunDataTreeEntry
          key={String(name)}
          name={name}
          value={child}
          path={[name]}
          depth={0}
          draggablePaths={draggablePaths}
        />
      ))}
    </ul>
  );
}
