import type { ReactNode } from 'react';
import { AccordionBody, AccordionHeading, AccordionItem, AccordionPanel, AccordionTrigger } from '@heroui/react';
import { CheckCircle2Icon } from 'lucide-react';

interface WizardStepProps {
  id: string;
  title: string;
  isDone: boolean;
  /** Cannot be opened now. */
  isLocked: boolean;
  children: ReactNode;
}

export function WizardStep({ id, title, isDone, isLocked, children }: Readonly<WizardStepProps>) {
  return (
    <AccordionItem id={id} aria-label={title} isDisabled={isLocked}>
      <AccordionHeading>
        <AccordionTrigger>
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
