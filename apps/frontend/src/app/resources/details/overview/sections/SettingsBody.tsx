import { ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSettingsLinks } from './useSettingsLinks';

export function SettingsBody({ resourceId }: Readonly<{ resourceId: number }>) {
  const links = useSettingsLinks(resourceId);
  return (
    <ul className="flex flex-col divide-y divide-separator">
      {links.map((link) => (
        <li key={link.key}>
          <Link to={link.href} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:underline">
            {link.title}
            <ChevronRightIcon className="size-4 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
