export enum ResourceFlowVariableScope {
  RESOURCE = 'resource',
  GLOBAL = 'global',
  /** Belongs to one flow: the flow of the node that reads or writes it. */
  FLOW = 'flow',
}
