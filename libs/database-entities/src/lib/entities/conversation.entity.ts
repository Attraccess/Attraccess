import { Entity, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, Column, Index } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';

// One introduction conversation per resource and asker; direct conversations leave both NULL, which never collide.
// The same goes for the conversations in which somebody asks a machine's managers for help.
@Entity()
@Index('IDX_conversation_introduction', ['introductionResourceId', 'introductionRequesterId'], { unique: true })
@Index('IDX_conversation_machine_help', ['machineHelpResourceId', 'machineHelpRequesterId'], { unique: true })
export class Conversation {
  @PrimaryGeneratedColumn()
  @ApiProperty({ description: 'The unique identifier of the conversation', example: 1 })
  id!: number;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'For an introduction group conversation, the resource it asks about; null for a 1:1 conversation',
    example: 1,
    nullable: true,
  })
  introductionResourceId!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'For an introduction group conversation, the user who asked; null for a 1:1 conversation',
    example: 1,
    nullable: true,
  })
  introductionRequesterId!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'For a group conversation with the managers of a machine, that machine; null otherwise',
    example: 1,
    nullable: true,
  })
  machineHelpResourceId!: number | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description: 'For a group conversation with the managers of a machine, the user who asked for help; null otherwise',
    example: 1,
    nullable: true,
  })
  machineHelpRequesterId!: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When this conversation was created',
    example: '2025-01-18T12:00:00.000Z',
  })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When this conversation was last updated',
    example: '2025-01-18T12:30:00.000Z',
  })
  updatedAt!: Date;
}
