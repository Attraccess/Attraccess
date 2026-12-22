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
    (reason) => reason as { getStatus(): number; getResponse(): { code: string; text: { en: string; de: string } } },
  );
  return { status: thrown?.getStatus(), ...thrown?.getResponse() };
}

const contract = (code: Parameters<typeof fromErrorEnvelope>[0]['code']) =>
  fromErrorEnvelope({ code, message: 'from the sidecar', correlationId: 'c', retryable: false });

describe('renaming a Matter device', () => {
  it.each([
    [contract('device_unreachable'), 409, 'device_unreachable', /nur ändern, während das Gerät erreichbar ist/],
    [contract('timeout'), 409, 'timeout', /nicht rechtzeitig geantwortet\. Prüfen Sie seinen Namen/],
    [contract('label_rejected'), 409, 'label_rejected', /abgelehnt/],
    [contract('label_not_writable'), 409, 'label_not_writable', /keinen Namen/],
    [contract('not_found'), 404, 'not_found', /gibt es in der Fabric nicht/],
    [
      new SidecarUnavailableError('The Matter sidecar is not connected.'),
      503,
      'sidecar_unavailable',
      /nicht erreichbar/,
    ],
    [contract('storage_unavailable'), 503, 'storage_unavailable', /keinen Speicher/],
    [contract('busy'), 409, 'busy', /beschäftigt/],
    [new SidecarRequestError('broken'), 500, 'sidecar_error', /abgelehnt/],
  ])('says %s in the language of the user', async (error, status, code, german) => {
    const failure = await failureOf(error);
    expect(failure).toMatchObject({ status, code });
    expect(failure.text?.de).toMatch(german);
    expect(failure.text?.en).toBeTruthy();
  });

  it('does not claim after a timeout that the name did not change', async () => {
    const { text } = await failureOf(contract('timeout'));
    expect(`${text?.en} ${text?.de}`).not.toMatch(/unchanged|not changed|nicht geändert|unverändert/);
  });
});
