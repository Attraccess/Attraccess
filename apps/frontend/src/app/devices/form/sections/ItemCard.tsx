import { Button, Disclosure } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useDeviceForm } from '../DeviceFormContext';

interface ItemCardProps {
  /** Its place in the definition: the card opens when the API reports something wrong there. */
  path: string;
  title: string;
  /** Something just added is there to be filled in. */
  startsOpen: boolean;
  /** Beside the title, such as the button that removes it. */
  aside: ReactNode;
  children: ReactNode;
}

/** One entry of a list in the form, folded to its name. Outlined, not a HeroUI Card: fields on one cannot be seen. */
export function ItemCard({ path, title, startsOpen, aside, children }: Readonly<ItemCardProps>) {
  const { hasIssueIn } = useDeviceForm();
  const [isOpen, setIsOpen] = useState(startsOpen);
  if (hasIssueIn(path) && !isOpen) setIsOpen(true);

  return (
    <div className="rounded-lg border border-border p-3" data-cy={`device-item-${path}`}>
      <Disclosure isExpanded={isOpen} onExpandedChange={setIsOpen}>
        <div className="flex items-center justify-between gap-2">
          <Disclosure.Heading className="min-w-0">
            <Button slot="trigger" variant="ghost" className="h-auto max-w-full justify-start whitespace-normal">
              <Disclosure.Indicator />
              <span className="text-left wrap-anywhere">{title}</span>
            </Button>
          </Disclosure.Heading>
          {aside}
        </div>
        <Disclosure.Content>
          {isOpen && <div className="flex flex-col gap-4 px-1 pt-3 pb-1">{children}</div>}
        </Disclosure.Content>
      </Disclosure>
    </div>
  );
}
