import type { FlowRepairProblemDto } from '@attraccess/react-query-client';

export interface ProblemGroup {
  nodeId: string | null;
  nodeName: string | null;
  nodeType: string | null;
  problems: FlowRepairProblemDto[];
}

/** The problems of the whole flow first, then node by node in the order they were found. */
export function groupProblemsByNode(problems: readonly FlowRepairProblemDto[]): ProblemGroup[] {
  const groups = new Map<string | null, ProblemGroup>();
  for (const problem of problems) {
    const { nodeId, nodeName, nodeType } = problem;
    const group = groups.get(nodeId) ?? { nodeId, nodeName, nodeType, problems: [] };
    group.problems.push(problem);
    groups.set(nodeId, group);
  }
  return [...groups.values()].sort((a, b) => Number(a.nodeId !== null) - Number(b.nodeId !== null));
}
