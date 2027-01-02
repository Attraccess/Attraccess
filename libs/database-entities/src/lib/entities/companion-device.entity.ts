import { Column, Entity, JoinTable, ManyToMany, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Exclude } from 'class-transformer';
import type { CameraAccess } from '@attraccess/application-models';
import { Resource } from './resource.entity';

@Entity()
export class CompanionDevice {
  @PrimaryGeneratedColumn()
  @ApiProperty({ description: 'The ID of the companion device' })
  id!: number;

  @Column({ type: 'text', nullable: false, default: 'Unnamed Device', unique: true })
  @ApiProperty({ description: 'The display name of the companion device' })
  name!: string;

  @Column({ type: 'text', nullable: false })
  @Exclude()
  tokenHash!: string;

  @ManyToMany(() => Resource)
  @JoinTable()
  @ApiProperty({ description: 'Resources this device controls', type: () => Resource, isArray: true })
  resources!: Resource[];

  @Column({ type: 'boolean', default: false })
  @ApiProperty({ description: 'Whether this device is currently locked (persisted so a restart re-locks)' })
  locked!: boolean;

  @Column({ type: 'integer', default: 30 })
  @ApiProperty({ description: 'Seconds without input after which the lock screen signs a person out' })
  autoLogoffSeconds!: number;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  @ApiProperty({ description: 'Last time this device connected' })
  lastConnection!: Date;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  @ApiProperty({ description: 'First time this device connected' })
  firstConnection!: Date;

  @Column({ type: 'text', nullable: true, default: null })
  @ApiProperty({ description: 'App version reported by this device on last connect', nullable: true })
  appVersion!: string | null;

  @Column({ type: 'text', nullable: true, default: null })
  @ApiProperty({
    description: 'What the device runs on, for example win32 or ipados; empty until reported',
    nullable: true,
  })
  platform!: string | null;

  @Column({ type: 'boolean', nullable: true, default: null })
  @ApiProperty({ description: 'iPads: whether the app could lock the iPad when it last tried', nullable: true })
  canLock!: boolean | null;

  @Column({ type: 'boolean', nullable: true, default: null })
  @ApiProperty({ description: 'iPads: whether they take photos after a wrong PIN; empty until chosen', nullable: true })
  pinPhotos!: boolean | null;

  @Column({ type: 'text', nullable: true, default: null })
  @ApiProperty({ description: 'iPads: whether the app may use the camera; empty until reported', nullable: true })
  cameraAccess!: CameraAccess | null;

  /** When `locked` was asked for. An older command that is carried out later does not count any more. */
  @Column({ type: 'timestamptz', nullable: true, default: null })
  @Exclude()
  lockChangedAt!: Date | null;
}
