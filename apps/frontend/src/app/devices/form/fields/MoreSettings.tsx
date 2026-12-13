import { Button, Disclosure } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useDeviceForm } from '../DeviceFormContext';
import { useFormTranslations } from '../useFormTranslations';

interface MoreSettingsProps {
  /** The places of its fields: it opens when the API reports something wrong there. */
  paths: readonly string[];
  children: ReactNode;
}

/** Keeps settings folded away that most devices do without. */
export function MoreSettings({ paths, children }: Readonly<MoreSettingsProps>) {
  const { t } = useFormTranslations();
  const { hasIssueIn } = useDeviceForm();
  const [isOpen, setIsOpen] = useState(false);
  const hasIssue = paths.some(hasIssueIn);
  // Stays open after the issue is solved, or the field would vanish while somebody types in it.
  if (hasIssue && !isOpen) setIsOpen(true);

  return (
    <Disclosure isExpanded={isOpen} onExpandedChange={setIsOpen}>
      <Disclosure.Heading>
        <Button slot="trigger" size="sm" variant="ghost">
          {t('more')}
          <Disclosure.Indicator />
        </Button>
      </Disclosure.Heading>
      <Disclosure.Content>{isOpen && <div className="flex flex-col gap-4 py-2">{children}</div>}</Disclosure.Content>
    </Disclosure>
  );
}
