import { createContext } from 'react';
import type { FitViewOptions } from '@xyflow/react';

/** The canvas's fit view options (see `useToolbarFitPadding`), for panels beside it that add nodes. */
export const FitViewOptionsContext = createContext<FitViewOptions>({});
