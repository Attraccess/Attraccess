import { createContext, useContext } from 'react';
import type { FabricReadinessValue } from './useFabricReadiness';

/** The page's fabric readiness and the way into the setup dialog, provided by FabricSetupProvider. */
export interface FabricSetupValue extends FabricReadinessValue {
  /** Opens the setup dialog in place (`canManage`); the user stays on the current tab. */
  openSetup: () => void;
}

const FabricSetupContext = createContext<FabricSetupValue | null>(null);

export const FabricSetupContextProvider = FabricSetupContext.Provider;

export function useFabricSetup(): FabricSetupValue {
  const value = useContext(FabricSetupContext);
  if (!value) throw new Error('useFabricSetup needs the Matter page.');
  return value;
}
