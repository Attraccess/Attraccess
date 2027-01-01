import { type ReactNode, useEffect, useRef } from 'react';
import { AccordionBody, AccordionHeading, AccordionItem, AccordionPanel, AccordionTrigger } from '@heroui/react';
import { CheckCircle2Icon } from 'lucide-react';

/** The panels open and close for 200 ms. */
const PANEL_ANIMATION_MS = 250;

interface WizardStepProps {
  id: string;
  title: string;
  isDone: boolean;
  isOpen: boolean;
  /** Cannot be opened now. */
  isLocked: boolean;
  children: ReactNode;
}

export function WizardStep({ id, title, isDone, isOpen, isLocked, children }: Readonly<WizardStepProps>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(isOpen);

  // The step before closes together with the focused control in it: keyboard and screen reader go on at this step.
  useEffect(() => {
    const hasOpened = isOpen && !wasOpen.current;
    wasOpen.current = isOpen;
    if (!hasOpened) return undefined;
    const focused = document.activeElement;
    if (focused === document.body || focused?.closest('[data-slot="accordion-panel"]')) {
      trigger.current?.focus({ preventScroll: true });
    }
    // A long step that closes above takes this one out of view.
    const timer = setTimeout(() => trigger.current?.scrollIntoView?.({ block: 'nearest' }), PANEL_ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [isOpen]);

  return (
    <AccordionItem id={id} aria-label={title} isDisabled={isLocked}>
      <AccordionHeading>
        <AccordionTrigger ref={trigger}>
          <span className="flex items-center gap-2">
            {isDone && <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden />}
            {title}
          </span>
        </AccordionTrigger>
      </AccordionHeading>
      <AccordionPanel>
        <AccordionBody>{children}</AccordionBody>
      </AccordionPanel>
    </AccordionItem>
  );
}
