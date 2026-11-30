import { BadRequestException } from '@nestjs/common';

/** A start the resource's rules do not allow (supervision, takeover). Answers like a plain 400. */
export class ReleaseNotPermittedException extends BadRequestException {}
