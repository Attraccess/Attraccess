import { Logger } from '@nestjs/common';
import type { FlowNodeRecord } from '@attraccess/application-models';
import type { FlowEditLeaseStore } from './flow-edit-lease.port';
import { type FlowTestRun, toTestRun } from './test-draft';

/** A test whose one run may start now, with the trigger nodes that start it. */
export interface ClaimedTestRun {
  nodes: FlowNodeRecord[];
  testRun: FlowTestRun;
}

/**
 * Starts the runs of tests in the flow editor. A test runs once: the first trigger that matches claims it, on whichever
 * API instance; every later one, and any trigger after the test ran out, is dropped. `changed` is told when a test is
 * claimed and when its run ends: what a resource offers (the buttons of a waiting test) changes then.
 */
export class FlowTestRuns {
  constructor(
    private readonly leases: FlowEditLeaseStore,
    private readonly logger: Logger,
    private readonly changed: (testRun: FlowTestRun) => void = () => undefined,
  ) {}

  /** Claims the tests the given (test) trigger nodes belong to; the nodes of a test that is taken are left out. */
  async claim(nodes: readonly FlowNodeRecord[]): Promise<ClaimedTestRun[]> {
    const byTest = new Map<string, FlowNodeRecord[]>();
    for (const node of nodes) {
      if (!node.testRunId) continue;
      const key = `${node.flowId}:${node.testRunId}`;
      byTest.set(key, [...(byTest.get(key) ?? []), node]);
    }
    if (byTest.size === 0) return [];
    const now = new Date();
    const armed = await this.leases.armedTests(now);
    const claimed: ClaimedTestRun[] = [];
    for (const triggerNodes of byTest.values()) {
      const { flowId, testRunId } = triggerNodes[0];
      const test = armed.find((candidate) => candidate.flowId === flowId && candidate.test.id === testRunId);
      if (!test || !(await this.leases.claimTest(flowId, test.test.id, now))) continue;
      const testRun = toTestRun(test);
      this.changed(testRun);
      // The nodes as the tested canvas has them now.
      claimed.push({ nodes: triggerNodes.map((node) => testRun.nodes.get(node.id) ?? node), testRun });
    }
    return claimed;
  }

  async finish(testRun: FlowTestRun, failed: boolean): Promise<void> {
    try {
      await this.leases.finishTest(testRun.flowId, testRun.testRunId, failed, new Date());
    } catch (error) {
      this.logger.warn(`The end of test ${testRun.testRunId} of flow ${testRun.flowId} was not recorded: ${error}`);
    }
    this.changed(testRun);
  }
}
