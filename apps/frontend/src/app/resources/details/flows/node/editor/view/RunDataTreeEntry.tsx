import { Code } from '@heroui/react';
import { useState } from 'react';
import { formatTemplatePath, type PathSegment } from '../../../insertValue/templatePath';
import { setTemplatePathDragData } from '../../../insertValue/templatePathDrag';
import { runDataEntries, runDataSize } from './runDataEntries';
import { RunDataTreeMore } from './RunDataTreeMore';

interface Props {
  name: PathSegment;
  value: unknown;
  /** The keys from the top of the data down to this one. */
  path: readonly PathSegment[];
  depth: number;
  /** The key can be dragged into a template field as its value path. */
  draggablePaths: boolean;
}

const isNested = (value: unknown): value is object => typeof value === 'object' && value !== null;

/**
 * One key of the tree view of run data, with its value or, for an object or list, its keys below (collapsible).
 * The keys below are only rendered while expanded: large data stays cheap until it is opened.
 */
export function RunDataTreeEntry({ name, value, path, depth, draggablePaths }: Readonly<Props>) {
  const [isOpen, setIsOpen] = useState(depth === 0);
  const templatePath = draggablePaths ? formatTemplatePath(path) : null;
  const key = (
    <span
      className={templatePath ? 'cursor-grab font-medium' : 'font-medium'}
      draggable={templatePath !== null}
      data-template-path={templatePath ?? undefined}
      onDragStart={templatePath ? (event) => setTemplatePathDragData(event.dataTransfer, templatePath) : undefined}
    >
      {String(name)}
    </span>
  );

  if (!isNested(value)) {
    return (
      <li className="flex min-w-0 items-baseline gap-2">
        {key}
        <Code className="truncate">{value === undefined ? 'undefined' : JSON.stringify(value)}</Code>
      </li>
    );
  }

  const size = runDataSize(value);
  return (
    <li>
      <details open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer">
          {key} <span className="text-muted">{Array.isArray(value) ? `[${size}]` : `{${size}}`}</span>
        </summary>
        {isOpen ? (
          <ul className="flex flex-col gap-1 pl-4 pt-1">
            {runDataEntries(value).map(([childName, childValue]) => (
              <RunDataTreeEntry
                key={String(childName)}
                name={childName}
                value={childValue}
                path={[...path, childName]}
                depth={depth + 1}
                draggablePaths={draggablePaths}
              />
            ))}
            <RunDataTreeMore total={size} />
          </ul>
        ) : null}
      </details>
    </li>
  );
}
