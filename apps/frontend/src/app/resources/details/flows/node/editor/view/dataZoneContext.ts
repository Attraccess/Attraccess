import { createContext, useContext } from 'react';

/** Where a step's input or output is shown: in its own column of the wide dialog, or in a tab below 1024px. */
export type DataZoneVariant = 'column' | 'tab';

export const DataZoneContext = createContext<DataZoneVariant>('column');

/** Read by `RunDataPanel` (provided by `NodeEditorLayout`): a column has its own heading, a tab is named by its tab. */
export const useDataZoneVariant = () => useContext(DataZoneContext);
