import { Link } from 'react-router-dom';
import { addDevicePath } from '../shared/devicePaths';
import type { AddOptionEntry } from './useAddOptions';

/** One entry of the picker: it opens the add page of the option. */
export function AddOptionRow({ entry, onOpen }: Readonly<{ entry: AddOptionEntry; onOpen: () => void }>) {
  const { provider, option } = entry;
  return (
    <li>
      <Link
        to={addDevicePath(provider, option.key)}
        onClick={onOpen}
        className="flex items-start gap-3 rounded-lg p-3 hover:bg-default focus-visible:outline-2 focus-visible:outline-focus"
        data-cy={`device-add-option-${provider}-${option.key}`}
      >
        <span className="mt-0.5 shrink-0 text-accent">{option.icon}</span>
        <span className="min-w-0">
          <span className="block font-medium wrap-anywhere">{option.title}</span>
          <span className="block text-sm text-muted wrap-anywhere">{option.description}</span>
        </span>
      </Link>
    </li>
  );
}
