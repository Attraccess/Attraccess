import { useMemo, type ReactNode } from 'react';
import { useFlowLogsContext } from '../context/flowLogsContext';
import { collectNodeRunData } from './nodeRunData';
import { NodeRunDataContext } from './nodeRunDataContext';

interface Props {
  flowId: number;
  /** The newest test this page started; its results win over recorded runs. Null before the first test. */
  testRunId: string | null;
  children: ReactNode;
}

/**
 * What each node of the open flow received and gave, from the live log entries since the editor opened. Kept in
 * memory only: it is gone once the editor closes.
 */
export function NodeRunDataProvider({ flowId, testRunId, children }: Readonly<Props>) {
  const { liveLogs } = useFlowLogsContext();
  const value = useMemo(() => collectNodeRunData(liveLogs, flowId, testRunId), [liveLogs, flowId, testRunId]);
  return <NodeRunDataContext.Provider value={value}>{children}</NodeRunDataContext.Provider>;
}
