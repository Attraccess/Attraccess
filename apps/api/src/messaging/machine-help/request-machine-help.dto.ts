import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional } from 'class-validator';

export class RequestMachineHelpDto {
  @ApiProperty({
    description: 'Id of the running session that cannot be ended. Without it your own session on the machine is meant.',
    required: false,
    type: Number,
  })
  @IsInt()
  @IsOptional()
  usageId?: number;
}
