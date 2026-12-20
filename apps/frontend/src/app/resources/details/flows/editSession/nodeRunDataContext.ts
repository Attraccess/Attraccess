// Kept apart from the provider so canvas nodes and the node editor can read it without importing the provider.
import { createContext } from 'react';
import type { NodeRunDataByNode } from './nodeRunData';

export const NodeRunDataContext = createContext<NodeRunDataByNode | undefined>(undefined);
