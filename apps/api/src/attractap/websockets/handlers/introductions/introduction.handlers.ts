import { Inject, Injectable } from '@nestjs/common';
import { AttractapDocumentationHandler } from '../documentation/documentation.handler';
import { AttractapResourceImageHandler } from '../resource-images/resource-image.handler';
import { AttractapMachineHelpHandler } from '../session/machine-help.handler';
import { AttractapIntroductionGrantHandler } from './introduction-grant.handler';
import { AttractapIntroductionRequestHandler } from './introduction-request.handler';
import { AttractapMassIntroductionStartHandler } from './mass-introduction-start.handler';

/**
 * Documentation and introductions at the reader (ATT-1568), the pictures of resources (ATT-1574) and the message to a
 * machine's managers (ATT-1760): one dependency of the gateway.
 */
@Injectable()
export class AttractapIntroductionHandlers {
  @Inject(AttractapDocumentationHandler)
  public readonly documentation: AttractapDocumentationHandler;

  @Inject(AttractapResourceImageHandler)
  public readonly resourceImage: AttractapResourceImageHandler;

  @Inject(AttractapIntroductionRequestHandler)
  public readonly request: AttractapIntroductionRequestHandler;

  @Inject(AttractapMachineHelpHandler)
  public readonly machineHelp: AttractapMachineHelpHandler;

  @Inject(AttractapIntroductionGrantHandler)
  public readonly grant: AttractapIntroductionGrantHandler;

  @Inject(AttractapMassIntroductionStartHandler)
  public readonly massStart: AttractapMassIntroductionStartHandler;
}
