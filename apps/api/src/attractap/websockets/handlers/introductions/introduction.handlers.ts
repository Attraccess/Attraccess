import { Inject, Injectable } from '@nestjs/common';
import { AttractapIntroductionGrantHandler } from './introduction-grant.handler';
import { AttractapIntroductionRequestHandler } from './introduction-request.handler';
import { AttractapMassIntroductionStartHandler } from './mass-introduction-start.handler';

/** What a signed-in person can do about introductions at the reader, as one dependency of the gateway. */
@Injectable()
export class AttractapIntroductionHandlers {
  @Inject(AttractapIntroductionRequestHandler)
  public readonly request: AttractapIntroductionRequestHandler;

  @Inject(AttractapIntroductionGrantHandler)
  public readonly grant: AttractapIntroductionGrantHandler;

  @Inject(AttractapMassIntroductionStartHandler)
  public readonly massStart: AttractapMassIntroductionStartHandler;
}
