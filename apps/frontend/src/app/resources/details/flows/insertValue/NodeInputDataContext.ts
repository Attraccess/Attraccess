import { createContext, useContext } from 'react';

export interface NodeInputData {
  /** The data that reached the node in the last test or log entry; undefined while there is none. */
  input: unknown | undefined;
  /** The data was cut short, so some values may be missing. */
  truncated?: boolean;
}

/** The input data of the node whose settings are open, for the insert-value picker. */
export const NodeInputDataContext = createContext<NodeInputData>({ input: undefined });

export function useNodeInputData(): NodeInputData {
  return useContext(NodeInputDataContext);
}
