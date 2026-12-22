// What a failed rename says: every error brings its text in both languages for the core device page.
import { SidecarRequestError, SidecarUnavailableError, fromErrorEnvelope } from '../client/errors';
import { MatterLabelService } from './label.service';

async function failureOf(error: unknown) {
  const service = new MatterLabelService(
    { connection: { request: jest.fn().mockRejectedValue(error) } } as never,
    { subject: jest.fn().mockResolvedValue({ device: null }) } as never,
    { record: jest.fn() } as never,
    { inventoryChanged: jest.fn() } as never,
  );
  const thrown = await service.write('5', { endpointId: 0, label: 'Lamp' }, null).then(
    () => undefined,
    (reason) =>
      reason as {
        getStatus(): number;
        getResponse(): { code: string; message: string; text: { en: string; de: string } };
      },
  );
  return { status: thrown?.getStatus(), ...thrown?.getResponse() };
}

const contract = (code: Parameters<typeof fromErrorEnvelope>[0]['code']) =>
  fromErrorEnvelope({ code, message: 'from the sidecar', correlationId: 'c', retryable: false });

describe('renaming a Matter device', () => {
  // The message is what the plugin's own endpoints always answered; it stays, whatever the device page shows.
  it.each([
    [
      contract('timeout'),
      409,
      'timeout',
      'The device did not answer in time. Check its name before trying again.',
      'Das Gerät hat nicht rechtzeitig geantwortet. Prüfen Sie seinen Namen, bevor Sie es erneut versuchen.',
    ],
    [
      contract('label_rejected'),
      409,
      'label_rejected',
      'The device refused this name. It may be too long or contain characters the device does not accept.',
      /diesen Namen abgelehnt/,
    ],
    [
      contract('label_not_writable'),
      409,
      'label_not_writable',
      'This part of the device has no name that can be written.',
      /keinen Namen/,
    ],
    [
      contract('not_found'),
      404,
      'not_found',
      'There is no such device or part in the fabric.',
      /gibt es in der Fabric nicht/,
    ],
    [
      new SidecarUnavailableError('The Matter sidecar is not connected.'),
      503,
      'sidecar_unavailable',
      'The Matter sidecar could not be reached.',
      /nicht erreichbar/,
    ],
    [
      contract('storage_unavailable'),
      503,
      'storage_unavailable',
      'The Matter sidecar has no storage attached: Matter is paused.',
      /keinen Speicher/,
    ],
    [
      contract('busy'),
      409,
      'busy',
      'The Matter sidecar is busy with another operation. Try again shortly.',
      /beschäftigt/,
    ],
    [
      new SidecarRequestError('broken'),
      500,
      'sidecar_error',
      'The Matter sidecar refused the request.',
      /Anfrage abgelehnt/,
    ],
  ])('says %s in the language of the user', async (error, status, code, message, german) => {
    const de = typeof german === 'string' ? german : expect.stringMatching(german);
    expect(await failureOf(error)).toEqual({ status, code, message, text: { en: message, de } });
  });

  it('says of an offline device that its name is stored on the device', async () => {
    expect(await failureOf(contract('device_unreachable'))).toEqual({
      status: 409,
      code: 'device_unreachable',
      message: 'The device could not be reached.',
      text: {
        en: 'The device could not be reached. Its name is stored on the device itself, so it can only be changed while the device is reachable.',
        de: 'Das Gerät war nicht erreichbar. Sein Name ist auf dem Gerät selbst gespeichert und lässt sich nur ändern, während das Gerät erreichbar ist.',
      },
    });
  });

  it('does not claim after a timeout that the name did not change', async () => {
    const { text } = await failureOf(contract('timeout'));
    expect(`${text?.en} ${text?.de}`).not.toMatch(/unchanged|not changed|nicht geändert|unverändert/);
  });
});
