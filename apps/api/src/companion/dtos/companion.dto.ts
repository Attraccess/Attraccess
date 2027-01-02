import { ApiProperty } from '@nestjs/swagger';

export class CompanionPlatformEntry {
  @ApiProperty({ example: 'linux' })
  platform: string;

  @ApiProperty({ example: 'x64' })
  arch: string;

  @ApiProperty({ example: 'companion-linux-x64.AppImage' })
  filename: string;

  @ApiProperty({
    example: 'e3b0c44298fc1c149afb...',
    required: false,
    description: 'SHA-256 hex digest of the binary for integrity verification',
  })
  sha256?: string;
}

export class CompanionManifestDto {
  @ApiProperty({ example: '1.0.0' })
  version: string;

  @ApiProperty({ example: 'abc123def456' })
  buildId: string;

  @ApiProperty({ type: [CompanionPlatformEntry] })
  platforms: CompanionPlatformEntry[];

  @ApiProperty({ required: false, description: 'Signed description of the release, checked by the apps' })
  signedRelease?: string;
}

export class CompanionVersionDto {
  @ApiProperty({ example: '1.0.0' })
  version: string;

  @ApiProperty({ example: 'abc123def456' })
  buildId: string;
}
