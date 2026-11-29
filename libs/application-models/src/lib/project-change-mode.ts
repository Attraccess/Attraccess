import { ResourceFormAction } from './form';
import { ResourceFlowNodeType } from './node-type';

/** What changing the project of a running session applies to. */
export enum ProjectChangeMode {
  /** The running usage record moves to the new project with everything used in it so far. */
  WHOLE_SESSION = 'whole-session',
  /** The running record ends and keeps its project; a continuation starts for the new one. */
  SPLIT = 'split',
}

/** The forms each way of changing the project asks for. */
export const PROJECT_CHANGE_FORM_ACTION: Record<ProjectChangeMode, ResourceFormAction> = {
  [ProjectChangeMode.WHOLE_SESSION]: ResourceFormAction.PROJECT_REASSIGN,
  [ProjectChangeMode.SPLIT]: ResourceFormAction.PROJECT_SWITCH,
};

/** The flow trigger each way of changing the project runs. */
export const PROJECT_CHANGE_FLOW_NODE: Record<ProjectChangeMode, ResourceFlowNodeType> = {
  [ProjectChangeMode.WHOLE_SESSION]: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED,
  [ProjectChangeMode.SPLIT]: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED,
};
