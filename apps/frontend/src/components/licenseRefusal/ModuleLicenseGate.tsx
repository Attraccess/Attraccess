import type { ReactNode } from 'react';
import { ModuleNotLicensedPage } from './ModuleNotLicensedPage';
import { useModuleLicense } from './useModuleLicense';

interface Props {
  /** The license module the page's API requests need (`RequiresLicense`). */
  module: string;
  /** The page's title, kept above the explanation when the module is missing. */
  title?: string;
  /** Mounted only while the license allows the module, so none of its queries runs (or polls) otherwise. */
  children: ReactNode;
}

/**
 * Renders a page only when the license allows its module. While the license loads it renders nothing, and when the
 * module is missing it explains why instead. A license that cannot be read keeps the page, and the API decides.
 */
export function ModuleLicenseGate({ module, title, children }: Readonly<Props>) {
  const { status, refusal } = useModuleLicense(module);
  if (status === 'loading') return null;
  if (refusal) return <ModuleNotLicensedPage refusal={refusal} title={title} data-cy={`${module}-not-licensed`} />;
  return children;
}
