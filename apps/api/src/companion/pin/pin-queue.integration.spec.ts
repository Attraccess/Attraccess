// A device that was offline for long sends its whole queue. On its own, because the message limit makes it slow.
import { CompanionGatewayService } from '../companion-gateway.service';
import { PinAuditRig, until, wrongPin } from '../../database/adapters/companion/pin-audit-rig.test-fixture';

jest.setTimeout(120_000);

describe('a full queue of PIN events', () => {
  let rig: PinAuditRig;
  beforeEach(async () => (rig = await PinAuditRig.create()));
  afterEach(() => rig.close());

  it('answers a lock command while 500 events arrive, and keeps the connection', async () => {
    const pc = await rig.device('linux');
    const events = Array.from({ length: 500 }, (_, index) => wrongPin({ wrongTries: index + 1 }));
    // As fast as the message limit allows with room for the answers to lock commands; an app is slower.
    const sending = (async () => {
      for (const event of events) {
        expect(await pc.report(event)).toMatchObject({ status: 'recorded' });
        await new Promise((resolve) => setTimeout(resolve, 85));
      }
    })();
    await until(() => pc.received('COMPANION_PIN_EVENT_ANSWER').length > 50);
    const asked = Date.now();
    await rig.nodes[0].app.get(CompanionGatewayService).sendLockCommand(pc.id);
    await pc.answer('COMPANION_LOCK_PC');
    expect(Date.now() - asked).toBeLessThan(5_000);
    await sending;
    expect(pc.closeCode).toBeUndefined();
    const entries = await rig.entries('device.pin_entered');
    expect(entries.map(({ details }) => details.wrongTries)).toEqual(events.map(({ wrongTries }) => wrongTries));
  });
});
