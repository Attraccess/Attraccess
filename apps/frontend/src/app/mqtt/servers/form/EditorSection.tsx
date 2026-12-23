import {
  Accordion,
  AccordionBody,
  AccordionHeading,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';

export interface EditorSectionProps {
  id: string;
  title: string;
  children: ReactNode;
  /**
   * Renders the content only while the section is open, so something live inside it (the message explorer) does not
   * run closed. Without it the content stays mounted, only hidden, so a draft and its unsaved-changes guard (the SCADA
   * feed form, the advanced fields) survive collapsing.
   */
  unmountWhenClosed?: boolean;
  /** Something inside needs attention: opens the section when this becomes true, and on every refused save after. */
  hasError?: boolean;
  /** Counts the refused saves. */
  attempt?: number;
  'data-cy'?: string;
}

/** A collapsed section of the MQTT server editor, headed at the level of the editor's cards. */
export function EditorSection({
  id,
  title,
  children,
  unmountWhenClosed = false,
  hasError = false,
  attempt = 0,
  'data-cy': dataCy,
}: Readonly<EditorSectionProps>) {
  const [expanded, setExpanded] = useState<Set<string | number>>(new Set());
  useEffect(() => {
    if (hasError) setExpanded(new Set([id]));
  }, [hasError, attempt, id]);
  const showContent = !unmountWhenClosed || expanded.has(id);

  return (
    <Accordion
      expandedKeys={expanded}
      onExpandedChange={(keys) => setExpanded(new Set(keys))}
      className="w-full rounded-2xl border border-default-200"
      data-cy={dataCy}
    >
      <AccordionItem id={id}>
        <AccordionHeading level={2}>
          <AccordionTrigger>{title}</AccordionTrigger>
        </AccordionHeading>
        <AccordionPanel>
          <AccordionBody className="flex flex-col gap-4">{showContent ? children : null}</AccordionBody>
        </AccordionPanel>
      </AccordionItem>
    </Accordion>
  );
}
