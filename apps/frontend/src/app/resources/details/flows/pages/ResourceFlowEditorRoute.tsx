import { useParams } from 'react-router-dom';
import { ResourceFlowEditorPage } from './ResourceFlowEditorPage';

/** Starts the editor afresh for each flow, so no open dialog or pending switch moves along to another one. */
export function ResourceFlowEditorRoute() {
  const { id, flowId } = useParams();
  return <ResourceFlowEditorPage key={`${id}:${flowId}`} />;
}
