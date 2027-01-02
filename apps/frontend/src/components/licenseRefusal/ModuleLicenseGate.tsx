import type { ReactNode } from 'react';
import { ModuleNotLicensedPage, type ModuleNotLicensedHeader } from './ModuleNotLicensedPage';
import { isSwitchedOff } from './isSwitchedOff';
import { SwitchedOffModule } from './SwitchedOffModule';
import { useModuleLicense } from './useModuleLicense';

interface Props extends ModuleNotLicensedHeader {
  /** The license module the page's API requests need (`RequiresLicense`). */
  module: string;
  /** Mounted only while the license allows the module, so none of its queries runs (or polls) otherwise. */
  children: ReactNode;
}

/**
 * Renders a page only when the license allows its module. While the license loads it renders nothing, and when the
 * module is missing it explains why instead, below the page's header (`title`, `subtitle`, `icon`, `backTo`). A
 * switched-off module is explained only to those who may switch it on; for everyone else the page does not exist. A
 * license that cannot be read keeps the page, and the API decides.
 */
export function ModuleLicenseGate({ module, children, ...header }: Readonly<Props>) {
  const { status, refusal } = useModuleLicense(module);
  if (status === 'loading') return null;
  if (!refusal) return children;
  const page = <ModuleNotLicensedPage refusal={refusal} {...header} data-cy={`${module}-not-licensed`} />;
  return isSwitchedOff(refusal) ? <SwitchedOffModule>{page}</SwitchedOffModule> : page;
}
