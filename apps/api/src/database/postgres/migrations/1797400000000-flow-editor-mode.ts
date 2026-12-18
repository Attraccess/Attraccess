import { MigrationInterface, QueryRunner } from 'typeorm';
import { fitsSimpleFlow, type SimpleFlowGraph } from './1797400000000-flow-editor-mode/frozen-simple-flow-matcher';

interface FlowRow {
  id: number;
}
interface NodeRow {
  id: string;
  type: string;
  data: unknown;
  positionX: number;
  positionY: number;
  flowId: number;
}
interface EdgeRow {
  id: string;
  source: string;
  sourceHandle: string | null;
  target: string;
  targetHandle: string | null;
  flowId: number;
}

/**
 * Simple flows (ATT-1607). Every flow gets an editor mode. A resource flow of a machine whose graph fits the simple-mode
 * wizard exactly (an empty graph does) becomes `simple`; every other flow, every flow of a door and every global flow
 * stays `advanced`, as does a stopped flow, which waits for its repair on the canvas. A graph the matcher cannot read
 * counts as not fitting.
 */
export class FlowEditorMode1797400000000 implements MigrationInterface {
  name = 'FlowEditorMode1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "flow" ADD "editorMode" character varying NOT NULL DEFAULT 'advanced'`);
    const flows: FlowRow[] = await queryRunner.query(
      `SELECT "flow"."id" FROM "flow" JOIN "resource" ON "resource"."id" = "flow"."resourceId" ` +
        `WHERE "flow"."scope" = 'resource' AND "resource"."type" = 'machine' AND "flow"."stopped" IS NULL`,
    );
    if (flows.length === 0) return;
    const ids = flows.map(({ id }) => id);
    const nodes: NodeRow[] = await queryRunner.query(
      `SELECT "id", "type", "data", "positionX", "positionY", "flowId" FROM "resource_flow_node" WHERE "flowId" = ANY($1)`,
      [ids],
    );
    const edges: EdgeRow[] = await queryRunner.query(
      `SELECT "id", "source", "sourceHandle", "target", "targetHandle", "flowId" FROM "resource_flow_edge" WHERE "flowId" = ANY($1)`,
      [ids],
    );
    const graphs = new Map<number, SimpleFlowGraph>(ids.map((id) => [id, { nodes: [], edges: [] }]));
    for (const { positionX, positionY, flowId, ...node } of nodes) {
      graphs
        .get(flowId)
        ?.nodes.push({ ...node, position: { x: positionX, y: positionY } } as SimpleFlowGraph['nodes'][0]);
    }
    for (const { flowId, ...edge } of edges) graphs.get(flowId)?.edges.push(edge);

    const simple = ids.filter((id) => fitsSafely(graphs.get(id) as SimpleFlowGraph));
    if (simple.length > 0) {
      await queryRunner.query(`UPDATE "flow" SET "editorMode" = 'simple' WHERE "id" = ANY($1)`, [simple]);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "flow" DROP COLUMN "editorMode"`);
  }
}

function fitsSafely(graph: SimpleFlowGraph): boolean {
  try {
    return fitsSimpleFlow(graph);
  } catch {
    return false;
  }
}
