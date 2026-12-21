import { createContext, useContext } from 'react';

/**
 * True while the step's settings can only be viewed (the flow is in view mode): the fields show their values but not
 * the buttons that would change them (insert a value, switch between a fixed value and an expression, add or remove
 * entries). Provided by `NodeEditor`; false elsewhere, e.g. for a field shown on its own.
 */
export const SettingsReadOnlyContext = createContext(false);

/** Read by the setting fields; see `SettingsReadOnlyContext`. */
export const useSettingsReadOnly = () => useContext(SettingsReadOnlyContext);
