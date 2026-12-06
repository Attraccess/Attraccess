import { Injectable } from '@nestjs/common';
import { conflict } from '../fabric/errors';

export type FabricOperation = 'commissioning' | 'removal' | 'sharing' | 'fabric';

/**
 * One commissioning session, removal, share or fabric creation at a time, in this plugin: the sidecar's single-flight
 * gate enforces the same on its side. A second request is refused with 409 `busy` instead of waiting. In memory only,
 * so a restart never leaves it held.
 */
@Injectable()
export class MatterOperationGate {
  private holder: { kind: FabricOperation } | null = null;

  /** Takes the gate for `kind`, or throws 409 `busy`. Returns the function that releases it (idempotent). */
  enter(kind: FabricOperation): () => void {
    if (this.holder) throw conflict('busy', 'Another Matter operation is in progress. Try again when it has finished.');
    const holder = { kind };
    this.holder = holder;
    return () => {
      if (this.holder === holder) this.holder = null;
    };
  }

  get busy(): boolean {
    return this.holder !== null;
  }
}
