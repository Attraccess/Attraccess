import { Code } from '@heroui/react';
import { memo, useMemo } from 'react';
import { RunDataTreeEntry } from './RunDataTreeEntry';
import { RunDataTreeMore } from './RunDataTreeMore';
import { runDataEntries, runDataSize } from './runDataEntries';

interface Props {
  value: unknown;
  /** Keys can be dragged into template fields as value paths. */
  draggablePaths: boolean;
}

/**
 * Run data as a collapsible tree of keys and values; objects at the top level start expanded. Memoised: a large tree
 * does not re-render when only its zone does, e.g. while a test that loads the input is polled.
 */
export const RunDataTree = memo(function RunDataTree({ value, draggablePaths }: Readonly<Props>) {
  const entries = useMemo(() => (typeof value === 'object' && value !== null ? runDataEntries(value) : null), [value]);
  if (!entries) return <Code>{JSON.stringify(value)}</Code>;
  const total = runDataSize(value as object);
  return (
    <ul className="flex flex-col gap-1 text-sm" data-cy="run-data-tree">
      {entries.map(([name, child]) => (
        <RunDataTreeEntry
          key={String(name)}
          name={name}
          value={child}
          path={[name]}
          depth={0}
          draggablePaths={draggablePaths}
        />
      ))}
      <RunDataTreeMore total={total} />
    </ul>
  );
});
