import type { StoppedFlowRecord } from '@attraccess/application-models';
import type { EncryptionService } from '../../../encryption/encryption.service';
import type { AuditCanvas } from '../flow-audit';

/** What a stopped flow held before the update, with its logins. Throws when the key of the server has changed. */
export const stoppedCanvas = (encryption: EncryptionService, { canvas }: StoppedFlowRecord): AuditCanvas =>
  JSON.parse(encryption.decrypt(canvas)) as AuditCanvas;
