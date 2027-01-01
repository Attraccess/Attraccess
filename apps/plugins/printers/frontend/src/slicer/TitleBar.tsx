import type { ReactNode } from 'react';
import { PageHeader } from '@attraccess/plugins-frontend-ui';

/** The bar with the way back and the name; `isPlain`: on a phone both are in the bar of the app, and nothing is left. */
export function TitleBar({
  title,
  backTo,
  isPlain = false,
  saved,
  children,
}: {
  title: string;
  backTo: string;
  isPlain?: boolean;
  saved?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={`pr:flex pr:shrink-0 pr:items-center pr:gap-3 pr:bg-surface pr:px-4 ${isPlain ? 'pr:md:border-b pr:md:border-border pr:md:py-2' : 'pr:border-b pr:border-border pr:py-2 pr:max-md:py-1.5'}`}
    >
      <div className="pr:flex pr:min-w-0 pr:flex-1 pr:items-center pr:gap-3">
        <div className="pr:min-w-0 pr:[&_h1]:text-lg pr:[&_h1]:truncate">
          <PageHeader title={title} backTo={backTo} noMargin />
        </div>
        {saved}
      </div>
      {children}
    </div>
  );
}
