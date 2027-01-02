/* eslint-disable @typescript-eslint/no-explicit-any -- The service fixture is assembled without Nest. */
import { LicenseError } from '../../../../license/license.service';
import { DocumentationType } from '@attraccess/application-models';
import { registerResourceListServiceFixture } from './service.test-fixture';

describe('documentation and introductions in the resource list', () => {
  const fixture = registerResourceListServiceFixture();
  const readerIntroductions = { requestInfo: jest.fn(), managementInfo: jest.fn() };

  beforeEach(() => {
    readerIntroductions.requestInfo.mockReset().mockResolvedValue({ state: 'nobody' });
    readerIntroductions.managementInfo.mockReset().mockResolvedValue(null);
    (fixture.service as any).readerIntroductions = readerIntroductions;
    const reader = fixture.createReaderFixture();
    Object.assign(reader.resources[0], {
      documentationType: DocumentationType.MARKDOWN,
      documentationMarkdown: '# Hallo',
    });
    fixture.attractapService.findReaderById.mockResolvedValue(reader);
  });

  const listFor = async (state: Record<string, unknown>) => {
    const socket = fixture.createMockSocket({ state: { verifiedUserId: 1, ...state } });
    await fixture.service.sendResourceListToSocket(socket);
    return socket.sendMessage.mock.calls[0][0].data.payload.resources[0];
  };
  const capable = { documentation: true, introductions: true };

  it('offers both to a reader that has them', async () => {
    readerIntroductions.managementInfo.mockResolvedValue({ groups: [] });
    expect(await listFor(capable)).toMatchObject({
      hasDocumentation: true,
      introductionRequest: { state: 'nobody' },
      introductionManagement: { groups: [] },
    });
    expect(readerIntroductions.requestInfo).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 10, true);
  });

  it('sends older firmware and signed-out readers the list they know', async () => {
    for (const state of [{}, { ...capable, verifiedUserId: null }]) {
      const resource = await listFor(state);
      for (const field of ['hasDocumentation', 'introductionRequest', 'introductionManagement']) {
        expect(resource).not.toHaveProperty(field);
      }
    }
    expect(readerIntroductions.managementInfo).not.toHaveBeenCalled();
  });

  it('has nothing to ask for when introduced', async () => {
    fixture.resourceUsageService.canControllResource.mockResolvedValue(true);
    expect(await listFor(capable)).not.toHaveProperty('introductionRequest');
  });

  it('keeps documentation from somebody who may not see the machine, also without the maintenance module', async () => {
    fixture.licenseService.verifyLicense.mockRejectedValue(new LicenseError('not licensed'));
    const allowed = await listFor(capable);
    expect(allowed).toMatchObject({ hasDocumentation: true, canRequestMaintenance: false });
    fixture.listVisibility.filterVisible.mockResolvedValue([]);
    expect(await listFor(capable)).not.toHaveProperty('hasDocumentation');
    expect(readerIntroductions.requestInfo).toHaveBeenLastCalledWith(expect.anything(), 10, false);
  });
});
