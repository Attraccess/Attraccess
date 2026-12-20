import {
  Accordion,
  AccordionBody,
  AccordionHeading,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@heroui/react';
import { useState, type ReactNode } from 'react';

export interface EditorSectionProps {
  id: string;
  title: string;
  /** Rendered only while the section is open, so something live inside it (the message explorer) is not running closed. */
  children: ReactNode;
  'data-cy'?: string;
}

/** A collapsed section of the MQTT server editor. Its content mounts when opened and unmounts when closed. */
export function EditorSection({ id, title, children, 'data-cy': dataCy }: Readonly<EditorSectionProps>) {
  const [expanded, setExpanded] = useState<Set<string | number>>(new Set());
  const isOpen = expanded.has(id);

  return (
    <Accordion
      expandedKeys={expanded}
      onExpandedChange={(keys) => setExpanded(new Set(keys))}
      className="w-full rounded-2xl border border-default-200"
      data-cy={dataCy}
    >
      <AccordionItem id={id}>
        <AccordionHeading>
          <AccordionTrigger>{title}</AccordionTrigger>
        </AccordionHeading>
        <AccordionPanel>
          <AccordionBody className="flex flex-col gap-4">{isOpen ? children : null}</AccordionBody>
        </AccordionPanel>
      </AccordionItem>
    </Accordion>
  );
}
