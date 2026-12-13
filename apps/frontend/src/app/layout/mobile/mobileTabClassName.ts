import { cn } from '@heroui/react';

/** The look of one mobile tab bar slot, shared by the page tabs and "More". */
export const mobileTabClassName = (isActive: boolean) =>
  cn(
    'relative z-10 flex h-full min-w-0 flex-col items-center justify-center gap-0.5 no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
    isActive ? 'font-semibold text-accent-soft-foreground' : 'font-normal text-muted',
  );
