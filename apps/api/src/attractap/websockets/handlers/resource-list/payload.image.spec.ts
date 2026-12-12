import { resourceImageVersion } from '../../../reader-images/resource-reader-images.service';
import { registerResourceListServiceFixture } from './service.test-fixture';

/** The resource list tells a reader which picture a resource has (ATT-1574). */
describe('resource list payload: imageVersion', () => {
  const fixture = registerResourceListServiceFixture();

  async function listed(...resources: Record<string, unknown>[]) {
    fixture.attractapService.findReaderById.mockResolvedValue(
      fixture.createReaderFixture({
        resources: resources.map((resource, index) => ({ id: 10 + index, type: 'machine', ...resource })),
      }),
    );
    const socket = fixture.createMockSocket({});
    await fixture.service.sendResourceListToSocket(socket);
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload.resources as { imageVersion: string }[];
  }

  it('is empty without a picture', async () => {
    const [none, missing] = await listed({ name: 'A', imageFilename: null }, { name: 'B' });
    expect(none.imageVersion).toBe('');
    expect(missing.imageVersion).toBe('');
  });

  it('follows the stored file, so a new picture is a new version', async () => {
    const [first] = await listed({ name: 'A', imageFilename: '1_aaa.jpg' });
    const [again] = await listed({ name: 'A', imageFilename: '1_aaa.jpg' });
    const [replaced] = await listed({ name: 'A', imageFilename: '2_bbb.jpg' });
    expect(first.imageVersion).toBe(resourceImageVersion('1_aaa.jpg'));
    expect(again.imageVersion).toBe(first.imageVersion);
    expect(replaced.imageVersion).not.toBe(first.imageVersion);
  });
});
