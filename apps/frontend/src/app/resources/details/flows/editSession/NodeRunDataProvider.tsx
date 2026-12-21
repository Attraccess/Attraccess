import { useLayoutEffect, useState, type ReactNode } from 'react';
import { useFlowLogsContext } from '../context/flowLogsContext';
import { collectNodeRunData } from './nodeRunData';
import { NodeRunDataContext } from './nodeRunDataContext';
import { createNodeRunDataStore } from './nodeRunDataStore';

interface Props {
  flowId: number;
  /** The newest test this page started; its results win over recorded runs. Null before the first test. */
  testRunId: string | null;
  /** Whether that test has finished; until then the data of earlier tests stays shown for nodes it did not reach. */
  testFinished: boolean;
  children: ReactNode;
}

/**
 * What each node of the open flow received and gave, from the live log entries since the editor opened. Kept in
 * memory only: it is gone once the editor closes. The store keeps unchanged entries, so a new log entry re-renders
 * only the nodes whose data it changes.
 */
export function NodeRunDataProvider({ flowId, testRunId, testFinished, children }: Readonly<Props>) {
  const { liveLogs } = useFlowLogsContext();
  const [store] = useState(() => createNodeRunDataStore(collectNodeRunData(liveLogs, flowId, testRunId)));
  useLayoutEffect(() => {
    store.set(collectNodeRunData(liveLogs, flowId, testRunId, store.get(), testFinished));
  }, [store, liveLogs, flowId, testRunId, testFinished]);
  return <NodeRunDataContext.Provider value={store}>{children}</NodeRunDataContext.Provider>;
}
