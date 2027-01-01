import { useEffect, useRef } from 'react';

/**
 * The heading of a page behind an email link, in the size of the other pages before sign-in. It takes the focus: these
 * states replace a form or a dialog, which would otherwise leave the focus nowhere and the change unannounced.
 */
export function LinkPageHeading({ children }: Readonly<{ children: string }>) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold outline-none">
      {children}
    </h1>
  );
}
