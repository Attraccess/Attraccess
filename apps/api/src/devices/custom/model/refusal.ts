import type { CustomDeviceReason } from '@attraccess/application-models';

/** Nothing was sent: what the definition or the arguments give is not something that can be sent. */
export class CustomDeviceRefusal extends Error {
  constructor(readonly reason: CustomDeviceReason) {
    super(reason);
    this.name = 'CustomDeviceRefusal';
  }
}
