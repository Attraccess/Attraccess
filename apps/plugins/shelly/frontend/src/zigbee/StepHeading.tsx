import type { ReactNode } from 'react';

/** The heading of a view of the Zigbee section. Focusable by script only: useFocusOnChange moves the focus to it. */
export function StepHeading({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <h3 tabIndex={-1} className="sh:font-medium sh:outline-none">
      {children}
    </h3>
  );
}
