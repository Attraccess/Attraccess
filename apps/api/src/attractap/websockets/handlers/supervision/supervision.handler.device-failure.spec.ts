// ATT-1760: what a reader hears when a supervised start fails, above all on a device.
import { ConflictException, HttpException } from '@nestjs/common';
import { DeviceNodeFailure } from '../../../../devices/errors';
import { ExternalEffectFailureError } from '../../../../resources/flows/errors/external-effect-failure.error';
import type { ReaderSupervisionCallbacks } from '../../../../resources/supervision/supervision.types';
import { AttractapEventType } from '../../websocket.types';
import { registerAttractapSupervisionHandlerFixture } from './handler.test-fixture';

describe('AttractapSupervisionHandler when a supervised start failed', () => {
  const fixture = registerAttractapSupervisionHandlerFixture();

  const deviceFailure = new ExternalEffectFailureError(
    'raw sentence',
    new DeviceNodeFailure('raw', 'controller-rejection', { lock: { deviceId: 'd', deviceName: 'Relay' } }),
    'controller-rejection',
  );
  const deviceAnswer = { error: 'START_DEVICE_FAILED', failure: { kind: 'refused', deviceName: 'Relay' } };

  /** Each way a reader hears of the failure; returns its socket. */
  const ways = {
    'an armed reader': async (error: Error) => {
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);
      const callbacks = (await fixture.arm()) as ReaderSupervisionCallbacks;
      callbacks.onFailed(error);
      return socket;
    },
    'the reader that asked': async (error: Error) => {
      const socket = fixture.makeSocket({ verifiedUserId: fixture.requester.id });
      await fixture.handler.handleSupervisionRequest(socket, {
        type: AttractapEventType.SUPERVISION_REQUEST,
        payload: { resourceId: fixture.RESOURCE_ID },
      });
      fixture.supervisionService.createReaderRequest.mock.calls[0][0].callbacks.onFailed(error);
      return socket;
    },
    'the reader with the supervisor card': async (error: Error) => {
      const socket = fixture.makeSocket({
        supervisionFlow: {
          resourceId: fixture.RESOURCE_ID,
          requesterUserId: fixture.requester.id,
          requestId: 'req-1',
          approvedSupervisorUserId: null,
          webInitiated: true,
        },
      });
      fixture.supervisionService.approve.mockRejectedValueOnce(error);
      const card = { uid: '04aabbcc', detectionId: 1 };
      await fixture.handler.handleSupervisorCardDetected(socket, card, fixture.RESOURCE_ID);
      return socket;
    },
  };

  describe.each(Object.entries(ways))('is told to %s', (_who, fail) => {
    it.each([
      ['a device failed', deviceFailure, deviceAnswer],
      [
        'a device failed on another instance, which leaves only the response',
        new HttpException(deviceFailure.getResponse(), 503),
        deviceAnswer,
      ],
      ['something else went wrong', new ConflictException('In use'), { error: 'In use' }],
    ])('when %s', async (_what, error, answer) => {
      const socket = await fail(error);

      const { type, payload } = (socket.sendMessage as jest.Mock).mock.calls.at(-1)[0].data;
      expect(type).toBe(AttractapEventType.SUPERVISION_RESOLVED);
      // Not every way names the machine.
      expect({ resourceId: fixture.RESOURCE_ID, ...payload }).toEqual({
        success: false,
        resourceId: fixture.RESOURCE_ID,
        ...answer,
      });
    });
  });
});
