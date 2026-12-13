import { ApiProperty } from '@nestjs/swagger';

/** A "Receive from flow" node that a "Send to flow" node can target. */
export class LinkReceiverDto {
  @ApiProperty({ description: 'The id of the receive node', example: 'TGVgqDzCKXKVr-XGUD5V3' })
  nodeId!: string;

  @ApiProperty({ description: 'The name of the receiver', example: 'Power off' })
  name!: string;

  @ApiProperty({ example: 3 })
  flowId!: number;

  @ApiProperty({ example: 'Main flow' })
  flowName!: string;

  @ApiProperty({ description: 'Whether the flow is switched on; sending to a switched-off flow fails the run' })
  flowEnabled!: boolean;

  @ApiProperty({ description: 'Whether the flow is stopped until it is repaired; sending to it fails the run' })
  flowStopped!: boolean;

  @ApiProperty({ enum: ['resource', 'global'], example: 'resource' })
  flowScope!: 'resource' | 'global';

  @ApiProperty({ description: 'The resource of a resource flow; null for a global flow', nullable: true, type: Number })
  resourceId!: number | null;

  @ApiProperty({ description: 'The name of that resource', nullable: true, type: String })
  resourceName!: string | null;
}
