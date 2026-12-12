import { Inject, Injectable } from '@nestjs/common';
import { AttractapDocumentationHandler } from '../documentation/documentation.handler';
import { AttractapIntroductionGrantHandler } from './introduction-grant.handler';
import { AttractapIntroductionRequestHandler } from './introduction-request.handler';
import { AttractapMassIntroductionStartHandler } from './mass-introduction-start.handler';

/** Documentation and introductions at the reader (ATT-1568), as one dependency of the gateway. */
@Injectable()
export class AttractapIntroductionHandlers {
  @Inject(AttractapDocumentationHandler)
  public readonly documentation: AttractapDocumentationHandler;

  @Inject(AttractapIntroductionRequestHandler)
  public readonly request: AttractapIntroductionRequestHandler;

  @Inject(AttractapIntroductionGrantHandler)
  public readonly grant: AttractapIntroductionGrantHandler;

  @Inject(AttractapMassIntroductionStartHandler)
  public readonly massStart: AttractapMassIntroductionStartHandler;
}
